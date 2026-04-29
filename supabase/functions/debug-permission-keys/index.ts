import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const TEMPLATE_USER_ID = 'bAsnn80F3NHhhinExXlU' // andres.palacio10@gmail.com

async function refreshAccessToken(refreshToken: string) {
  const clientId = Deno.env.get('GHL_CLIENT_ID')!
  const clientSecret = Deno.env.get('GHL_CLIENT_SECRET')!
  const r = await fetch('https://services.leadconnectorhq.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
    body: new URLSearchParams({
      client_id: clientId, client_secret: clientSecret,
      grant_type: 'refresh_token', refresh_token: refreshToken,
    }),
  })
  if (!r.ok) return null
  return await r.json()
}

async function fetchUser(userId: string, token: string) {
  const r = await fetch(`https://services.leadconnectorhq.com/users/${userId}`, {
    headers: {
      'Authorization': `Bearer ${token}`,
      'Version': '2021-07-28',
      'Accept': 'application/json',
    },
  })
  if (!r.ok) {
    const txt = await r.text()
    throw new Error(`GHL ${r.status} on ${userId}: ${txt}`)
  }
  return await r.json()
}

async function findUserIdByEmail(email: string, token: string, companyId: string): Promise<string | null> {
  const r = await fetch(
    `https://services.leadconnectorhq.com/users/search?companyId=${companyId}&query=${encodeURIComponent(email)}&limit=100`,
    {
      headers: {
        'Authorization': `Bearer ${token}`,
        'Version': '2021-07-28',
        'Accept': 'application/json',
      },
    },
  )
  if (!r.ok) return null
  const data = await r.json()
  const users = data?.users || []
  const found = users.find((u: any) => (u.email || '').toLowerCase() === email.toLowerCase())
  return found?.id || null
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
    const { data: claims, error: claimsErr } = await userClient.auth.getClaims(authHeader.replace('Bearer ', ''))
    if (claimsErr || !claims?.claims) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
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
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const body = await req.json().catch(() => ({}))
    const referenceInput: string = (body.referenceUserId || body.referenceEmail || '').trim()
    const templateInput: string = (body.templateUserId || body.templateEmail || '').trim()
    if (!referenceInput) {
      return new Response(JSON.stringify({ error: 'Pasa referenceUserId o referenceEmail' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { data: tokenRow, error: tokenErr } = await admin
      .from('ghl_oauth_tokens').select('*').limit(1).single()
    if (tokenErr || !tokenRow) {
      return new Response(JSON.stringify({ error: 'No OAuth tokens' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    let accessToken = tokenRow.access_token
    if (new Date(tokenRow.expires_at) <= new Date()) {
      const refreshed = await refreshAccessToken(tokenRow.refresh_token)
      if (!refreshed?.access_token) {
        return new Response(JSON.stringify({ error: 'Refresh failed' }), {
          status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      accessToken = refreshed.access_token
      await admin.from('ghl_oauth_tokens').update({
        access_token: refreshed.access_token,
        refresh_token: refreshed.refresh_token,
        expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
      }).eq('id', tokenRow.id)
    }

    // Resolve reference: id or email
    let referenceUserId = referenceInput
    if (referenceInput.includes('@')) {
      const found = await findUserIdByEmail(referenceInput, accessToken, tokenRow.company_id)
      if (!found) {
        return new Response(JSON.stringify({ error: `No se encontró usuario con email ${referenceInput}` }), {
          status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      referenceUserId = found
    }

    // Resolve template (override): id, email, or default andres
    let templateUserId = TEMPLATE_USER_ID
    if (templateInput) {
      if (templateInput.includes('@')) {
        const found = await findUserIdByEmail(templateInput, accessToken, tokenRow.company_id)
        if (!found) {
          return new Response(JSON.stringify({ error: `No se encontró template con email ${templateInput}` }), {
            status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          })
        }
        templateUserId = found
      } else {
        templateUserId = templateInput
      }
    }

    const [template, reference] = await Promise.all([
      fetchUser(templateUserId, accessToken),
      fetchUser(referenceUserId, accessToken),
    ])

    const tPerms = template.permissions || {}
    const rPerms = reference.permissions || {}
    const tScopes: string[] = Array.isArray(template.scopes) ? template.scopes : []
    const rScopes: string[] = Array.isArray(reference.scopes) ? reference.scopes : []
    const tSAO: string[] = Array.isArray(template.scopesAssignedToOnly) ? template.scopesAssignedToOnly : []
    const rSAO: string[] = Array.isArray(reference.scopesAssignedToOnly) ? reference.scopesAssignedToOnly : []

    // Permissions diff: keys true in reference but not true in template
    const permsOnlyInReference: Record<string, any> = {}
    const permsDifferent: Record<string, { template: any; reference: any }> = {}
    for (const k of Object.keys(rPerms)) {
      if (rPerms[k] === true && tPerms[k] !== true) {
        permsOnlyInReference[k] = rPerms[k]
      } else if (tPerms[k] !== rPerms[k]) {
        permsDifferent[k] = { template: tPerms[k], reference: rPerms[k] }
      }
    }
    // Also missing keys (present in reference, absent in template)
    const permKeysMissingInTemplate = Object.keys(rPerms).filter(k => !(k in tPerms))

    const scopesOnlyInReference = rScopes.filter(s => !tScopes.includes(s))
    const scopesOnlyInTemplate = tScopes.filter(s => !rScopes.includes(s))

    const saoOnlyInReference = rSAO.filter(s => !tSAO.includes(s))
    const saoOnlyInTemplate = tSAO.filter(s => !rSAO.includes(s))

    const result = {
      templateUser: { id: templateUserId, email: template.email, name: `${template.firstName} ${template.lastName}` },
      referenceUser: { id: referenceUserId, email: reference.email, name: `${reference.firstName} ${reference.lastName}` },
      counts: {
        templatePerms: Object.keys(tPerms).length,
        referencePerms: Object.keys(rPerms).length,
        templateScopes: tScopes.length,
        referenceScopes: rScopes.length,
        templateScopesAssignedToOnly: tSAO.length,
        referenceScopesAssignedToOnly: rSAO.length,
      },
      diff: {
        permsOnlyTrueInReference: permsOnlyInReference,
        permsDifferent,
        permKeysMissingInTemplate,
        scopesOnlyInReference,
        scopesOnlyInTemplate,
        scopesAssignedToOnly_OnlyInReference: saoOnlyInReference,
        scopesAssignedToOnly_OnlyInTemplate: saoOnlyInTemplate,
      },
      raw: {
        template: { permissions: tPerms, scopes: tScopes, scopesAssignedToOnly: tSAO },
        reference: { permissions: rPerms, scopes: rScopes, scopesAssignedToOnly: rSAO },
      },
    }

    return new Response(JSON.stringify(result, null, 2), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (e) {
    console.error('debug-permission-keys error:', e)
    return new Response(JSON.stringify({ error: String(e?.message || e) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
