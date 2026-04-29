import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import {
  fetchGhlUser,
  findGhlUserByEmail,
  extractBundle,
  reinforceBundle,
  buildUserPayload,
  hardenUser,
} from '../_shared/ghl-user-payload.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
}

const GHL_BASE = 'https://services.leadconnectorhq.com'

async function refreshAccessToken(refreshToken: string) {
  const r = await fetch(`${GHL_BASE}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: Deno.env.get('GHL_CLIENT_ID')!,
      client_secret: Deno.env.get('GHL_CLIENT_SECRET')!,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  })
  if (!r.ok) return null
  return await r.json()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const userClient = createClient(supabaseUrl, anon, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: claims } = await userClient.auth.getClaims(authHeader.replace('Bearer ', ''))
    if (!claims?.claims) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const admin = createClient(supabaseUrl, service)
    const { data: ownerCheck } = await admin
      .from('user_roles')
      .select('role')
      .eq('user_id', claims.claims.sub)
      .eq('role', 'owner')
      .maybeSingle()
    if (!ownerCheck) {
      return new Response(JSON.stringify({ error: 'Solo owner' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const body = await req.json().catch(() => ({}))
    const sourceInput: string = (body.source || body.sourceEmail || body.sourceUserId || '').trim()
    const targetInput: string = (body.target || body.targetEmail || body.targetUserId || '').trim()
    const dryRun: boolean = body.dryRun === true

    if (!sourceInput || !targetInput) {
      return new Response(
        JSON.stringify({ error: 'Pasa source (usuario funcional) y target (usuario a reparar)' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    const { data: tokenRow } = await admin
      .from('ghl_oauth_tokens')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(1)
      .single()
    let accessToken = tokenRow!.access_token
    const companyId = tokenRow!.company_id
    if (new Date(tokenRow!.expires_at) <= new Date()) {
      const refreshed = await refreshAccessToken(tokenRow!.refresh_token)
      if (!refreshed?.access_token) {
        return new Response(JSON.stringify({ error: 'Refresh failed' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      accessToken = refreshed.access_token
      await admin.from('ghl_oauth_tokens').update({
        access_token: refreshed.access_token,
        refresh_token: refreshed.refresh_token,
        expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
      }).eq('id', tokenRow!.id)
    }

    // Resolve source
    let sourceUser: any
    if (sourceInput.includes('@')) {
      sourceUser = await findGhlUserByEmail(sourceInput, accessToken, companyId)
    } else {
      sourceUser = await fetchGhlUser(sourceInput, accessToken)
    }
    if (!sourceUser) {
      return new Response(JSON.stringify({ error: `No se encontró source ${sourceInput}` }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    // Re-fetch full record (search returns trimmed payload)
    sourceUser = await fetchGhlUser(sourceUser.id, accessToken)

    // Resolve target
    let targetUser: any
    if (targetInput.includes('@')) {
      targetUser = await findGhlUserByEmail(targetInput, accessToken, companyId)
    } else {
      targetUser = await fetchGhlUser(targetInput, accessToken)
    }
    if (!targetUser) {
      return new Response(JSON.stringify({ error: `No se encontró target ${targetInput}` }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    targetUser = await fetchGhlUser(targetUser.id, accessToken)

    const sourceBundle = reinforceBundle(extractBundle(sourceUser))
    const targetBundle = extractBundle(targetUser)

    // Compute diff
    const diff = {
      type: { source: sourceBundle.type, target: targetBundle.type },
      role: { source: sourceBundle.role, target: targetBundle.role },
      restrictSubAccount: {
        source: sourceBundle.restrictSubAccount,
        target: targetBundle.restrictSubAccount,
      },
      missingScopes: sourceBundle.scopes.filter(s => !targetBundle.scopes.includes(s)),
      extraScopes: targetBundle.scopes.filter(s => !sourceBundle.scopes.includes(s)),
      missingSAO: sourceBundle.scopesAssignedToOnly.filter(
        s => !targetBundle.scopesAssignedToOnly.includes(s),
      ),
      extraSAO: targetBundle.scopesAssignedToOnly.filter(
        s => !sourceBundle.scopesAssignedToOnly.includes(s),
      ),
      permissionDiffs: Object.keys(sourceBundle.permissions).filter(
        k => sourceBundle.permissions[k] !== (targetBundle.permissions as any)[k],
      ),
    }

    // Build clone payload — keep target's locationIds (don't move them around)
    const cloneBundle = {
      ...sourceBundle,
      type: targetBundle.type ?? sourceBundle.type,
      role: targetBundle.role ?? sourceBundle.role,
      restrictSubAccount: false,
      locationIds:
        targetBundle.locationIds && targetBundle.locationIds.length > 0
          ? targetBundle.locationIds
          : sourceBundle.locationIds,
    }
    const payload = buildUserPayload({
      companyId,
      bundle: cloneBundle,
    })

    if (dryRun) {
      return new Response(
        JSON.stringify({
          mode: 'dryRun',
          source: { id: sourceUser.id, email: sourceUser.email },
          target: { id: targetUser.id, email: targetUser.email },
          diff,
          payloadPreview: {
            type: payload.type,
            role: payload.role,
            scopesCount: payload.scopes.length,
            scopesAssignedToOnlyCount: payload.scopesAssignedToOnly.length,
            permissionsKeys: Object.keys(payload.permissions).length,
            includesTeamMgmt:
              payload.scopes.includes('users/team-management.write') &&
              payload.scopesAssignedToOnly.includes('users/team-management.write'),
            locationIdsCount: payload.locationIds.length,
          },
        }, null, 2),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    const harden = await hardenUser({
      userId: targetUser.id,
      accessToken,
      payload,
    })

    const after = harden.verification
    const afterBundle = after ? extractBundle(after) : null
    const verifyDiff = afterBundle
      ? {
          missingScopes: payload.scopes.filter((s: string) => !afterBundle.scopes.includes(s)),
          missingSAO: payload.scopesAssignedToOnly.filter(
            (s: string) => !afterBundle.scopesAssignedToOnly.includes(s),
          ),
          teamMgmtPersisted:
            afterBundle.scopes.includes('users/team-management.write') &&
            afterBundle.scopesAssignedToOnly.includes('users/team-management.write'),
        }
      : null

    return new Response(
      JSON.stringify({
        source: { id: sourceUser.id, email: sourceUser.email },
        target: { id: targetUser.id, email: targetUser.email },
        diff,
        putStatus: harden.status,
        putBodyPreview: harden.bodyPreview,
        verifyDiff,
        success: harden.status >= 200 && harden.status < 300 && verifyDiff?.teamMgmtPersisted === true,
      }, null, 2),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (e: any) {
    console.error('clone-ghl-user-permissions error:', e)
    return new Response(JSON.stringify({ error: String(e?.message || e) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
