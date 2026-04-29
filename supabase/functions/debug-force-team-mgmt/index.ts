import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { getTemplateUserBundle } from '../_shared/ghl-template-permissions.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

async function refreshAccessToken(refreshToken: string) {
  const r = await fetch('https://services.leadconnectorhq.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
    body: new URLSearchParams({
      client_id: Deno.env.get('GHL_CLIENT_ID')!,
      client_secret: Deno.env.get('GHL_CLIENT_SECRET')!,
      grant_type: 'refresh_token', refresh_token: refreshToken,
    }),
  })
  if (!r.ok) return null
  return await r.json()
}

async function findUserIdByEmail(email: string, token: string, companyId: string): Promise<string | null> {
  const r = await fetch(
    `https://services.leadconnectorhq.com/users/search?companyId=${companyId}&query=${encodeURIComponent(email)}&limit=100`,
    { headers: { 'Authorization': `Bearer ${token}`, 'Version': '2021-07-28', 'Accept': 'application/json' } },
  )
  if (!r.ok) return null
  const data = await r.json()
  return (data?.users || []).find((u: any) => (u.email || '').toLowerCase() === email.toLowerCase())?.id || null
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
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const userClient = createClient(supabaseUrl, anon, { global: { headers: { Authorization: authHeader } } })
    const { data: claims } = await userClient.auth.getClaims(authHeader.replace('Bearer ', ''))
    if (!claims?.claims) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const admin = createClient(supabaseUrl, service)
    const { data: ownerCheck } = await admin
      .from('user_roles').select('role').eq('user_id', claims.claims.sub).eq('role', 'owner').maybeSingle()
    if (!ownerCheck) {
      return new Response(JSON.stringify({ error: 'Solo owner' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const body = await req.json().catch(() => ({}))
    const targetInput: string = (body.userId || body.email || '').trim()
    if (!targetInput) {
      return new Response(JSON.stringify({ error: 'Pasa userId o email' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { data: tokenRow } = await admin.from('ghl_oauth_tokens').select('*').limit(1).single()
    let accessToken = tokenRow!.access_token
    const companyId = tokenRow!.company_id
    if (new Date(tokenRow!.expires_at) <= new Date()) {
      const refreshed = await refreshAccessToken(tokenRow!.refresh_token)
      if (!refreshed?.access_token) {
        return new Response(JSON.stringify({ error: 'Refresh failed' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }
      accessToken = refreshed.access_token
      await admin.from('ghl_oauth_tokens').update({
        access_token: refreshed.access_token,
        refresh_token: refreshed.refresh_token,
        expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
      }).eq('id', tokenRow!.id)
    }

    let targetUserId = targetInput
    if (targetInput.includes('@')) {
      const found = await findUserIdByEmail(targetInput, accessToken, companyId)
      if (!found) {
        return new Response(JSON.stringify({ error: `No se encontró usuario ${targetInput}` }), {
          status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      targetUserId = found
    }

    // Get current state (full payload)
    const beforeR = await fetch(`https://services.leadconnectorhq.com/users/${targetUserId}`, {
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Version': '2021-07-28', 'Accept': 'application/json' },
    })
    const before = await beforeR.json()

    // Get template bundle for full sync
    const bundle = await getTemplateUserBundle(accessToken)

    const TEAM_MGMT = ['users/team-management.write', 'users/team-management.readonly']
    const fullScopes = Array.from(new Set([...(bundle.scopes || []), ...TEAM_MGMT]))
    const fullSAO = Array.from(new Set([...(bundle.scopesAssignedToOnly || []), ...TEAM_MGMT]))

    // FIX: include companyId + locationIds + type/role from current user (GHL requires it)
    const putBody = {
      companyId,
      type: before.type || 'account',
      role: before.role || 'admin',
      locationIds: before.roles?.locationIds || [],
      permissions: bundle.permissions,
      scopes: fullScopes,
      scopesAssignedToOnly: fullSAO,
    }
    const r1 = await fetch(`https://services.leadconnectorhq.com/users/${targetUserId}`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
        'Accept': 'application/json',
      },
      body: JSON.stringify(putBody),
    })
    const r1Text = await r1.text()

    // Check after
    await new Promise(res => setTimeout(res, 1500))
    const afterR = await fetch(`https://services.leadconnectorhq.com/users/${targetUserId}`, {
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Version': '2021-07-28', 'Accept': 'application/json' },
    })
    const after = await afterR.json()

    const teamMgmtBefore = (before.scopes || []).filter((s: string) => s.startsWith('users/team-management'))
    const teamMgmtAfter = (after.scopes || []).filter((s: string) => s.startsWith('users/team-management'))
    const teamMgmtSAOBefore = (before.scopesAssignedToOnly || []).filter((s: string) => s.startsWith('users/team-management'))
    const teamMgmtSAOAfter = (after.scopesAssignedToOnly || []).filter((s: string) => s.startsWith('users/team-management'))

    return new Response(JSON.stringify({
      targetUserId,
      email: before.email,
      targetType: before.type,
      targetRole: before.role,
      sentScopesCount: fullScopes.length,
      sentScopesAssignedToOnlyCount: fullSAO.length,
      sentIncludedTeamMgmt: TEAM_MGMT.every(s => fullScopes.includes(s)),
      putResponse: { status: r1.status, body: r1Text.slice(0, 800) },
      before: {
        scopesCount: (before.scopes || []).length,
        scopesAssignedToOnlyCount: (before.scopesAssignedToOnly || []).length,
        teamMgmtScopes: teamMgmtBefore,
        teamMgmtSAO: teamMgmtSAOBefore,
      },
      after: {
        scopesCount: (after.scopes || []).length,
        scopesAssignedToOnlyCount: (after.scopesAssignedToOnly || []).length,
        teamMgmtScopes: teamMgmtAfter,
        teamMgmtSAO: teamMgmtSAOAfter,
      },
      diagnosis: r1.status !== 200
        ? `❌ PUT falló con ${r1.status}`
        : teamMgmtAfter.length === TEAM_MGMT.length
          ? '✅ team-management se persistió correctamente'
          : '❌ GHL aceptó el PUT pero ELIMINÓ users/team-management.* (probable: scope solo permitido en type:agency, no account)',
    }, null, 2), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (e) {
    console.error('debug-force-team-mgmt error:', e)
    return new Response(JSON.stringify({ error: String((e as Error)?.message || e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
