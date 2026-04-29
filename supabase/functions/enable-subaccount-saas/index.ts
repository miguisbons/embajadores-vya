// v3 inlined: usa PIT (GHL_AGENCY_PIT_TOKEN) + endpoint /saas/bulk-enable-saas/{companyId}
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const SAAS_BASE = 'https://services.leadconnectorhq.com'

function pitHeaders(pit: string): HeadersInit {
  return {
    'Authorization': `Bearer ${pit}`,
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'Version': '2023-02-21',
  }
}

async function logAttempt(admin: ReturnType<typeof createClient>, args: {
  subaccountId?: string | null
  ghlLocationId: string
  success: boolean
  httpStatus?: number
  endpoint?: string
  errorMessage?: string
  responseSnippet?: string
  attemptCount: number
  triggeredBy?: string
}) {
  try {
    await admin.from('saas_activation_attempts').insert({
      subaccount_id: args.subaccountId ?? null,
      ghl_location_id: args.ghlLocationId,
      success: args.success,
      http_status: args.httpStatus ?? null,
      http_method: 'POST',
      ghl_endpoint: args.endpoint ?? null,
      error_message: args.errorMessage ?? null,
      response_snippet: args.responseSnippet ?? null,
      attempt_count: args.attemptCount,
      source: 'manual-retry',
      triggered_by: args.triggeredBy ?? null,
    })
  } catch (err) {
    console.error('[SAAS][log] failed:', err)
  }
}

async function fetchFirstPlanId(pit: string, companyId: string): Promise<{ id: string | null; debug: string }> {
  const candidates = [
    `${SAAS_BASE}/saas/agency-plans/${companyId}`,
    `${SAAS_BASE}/saas/agency/plans?companyId=${companyId}`,
    `${SAAS_BASE}/saas/agency/${companyId}/plans`,
  ]
  const debugLines: string[] = []
  for (const url of candidates) {
    try {
      const res = await fetch(url, { headers: pitHeaders(pit) })
      const text = await res.text().catch(() => '')
      debugLines.push(`${url} -> ${res.status} ${text.slice(0, 120)}`)
      if (!res.ok) continue
      const json = JSON.parse(text)
      const plans = Array.isArray(json) ? json : (json.plans || json.data || json.agencyPlans || [])
      if (plans.length > 0) {
        const plan = plans[0]
        const id = plan._id || plan.id || plan.planId || plan.saasPlanId
        if (id) return { id, debug: debugLines.join(' | ') }
      }
    } catch (err) {
      debugLines.push(`${url} -> error ${err}`)
    }
  }
  return { id: null, debug: debugLines.join(' | ') }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const pit = Deno.env.get('GHL_AGENCY_PIT_TOKEN')

    if (!pit) {
      return new Response(JSON.stringify({ error: 'GHL_AGENCY_PIT_TOKEN no configurado' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const { data: userData, error: userError } = await supabaseUser.auth.getUser()
    if (userError || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const userId = userData.user.id

    const { locationId } = await req.json()
    if (!locationId) {
      return new Response(JSON.stringify({ error: 'locationId is required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    const { data: subRow, error: subErr } = await supabaseAdmin
      .from('ghl_subaccounts')
      .select('id, user_id, ghl_location_id')
      .eq('ghl_location_id', locationId)
      .maybeSingle()
    if (subErr || !subRow) {
      return new Response(JSON.stringify({ error: 'Subaccount not found' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { data: ownerRole } = await supabaseAdmin
      .from('user_roles').select('role').eq('user_id', userId).eq('role', 'owner').maybeSingle()
    if (!ownerRole && subRow.user_id !== userId) {
      return new Response(JSON.stringify({ error: 'Forbidden' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Cargamos companyId del OAuth (lo necesitamos aunque la auth sea PIT)
    const { data: tokenData } = await supabaseAdmin
      .from('ghl_oauth_tokens').select('company_id').order('updated_at', { ascending: false }).limit(1).maybeSingle()
    const companyId = tokenData?.company_id
    if (!companyId) {
      return new Response(JSON.stringify({ error: 'No companyId disponible (conecta OAuth primero)' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // 1. Obtener saasPlanId
    const planRes = await fetchFirstPlanId(pit, companyId)
    if (!planRes.id) {
      const msg = `No se encontraron planes SaaS. Debug: ${planRes.debug}`
      console.error(`[SAAS] ${msg}`)
      await logAttempt(supabaseAdmin, {
        subaccountId: subRow.id, ghlLocationId: locationId, success: false,
        attemptCount: 1, errorMessage: msg.slice(0, 500), triggeredBy: userId,
      })
      return new Response(JSON.stringify({ success: false, error: msg }), {
        status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // 2. POST bulk-enable-saas
    const endpoint = `${SAAS_BASE}/saas/bulk-enable-saas/${companyId}`
    const body = { locationIds: [locationId], isSaaSV2: true, saasPlanId: planRes.id }

    let success = false
    let lastStatus = 0
    let lastSnippet = ''

    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST', headers: pitHeaders(pit), body: JSON.stringify(body),
        })
        const text = await res.text().catch(() => '')
        lastStatus = res.status
        lastSnippet = text.slice(0, 500)

        if (res.ok || res.status === 201 || res.status === 409) {
          console.log(`[SAAS] ✓ Activado ${locationId} (intento ${attempt}, ${res.status})`)
          await logAttempt(supabaseAdmin, {
            subaccountId: subRow.id, ghlLocationId: locationId, success: true,
            httpStatus: res.status, endpoint, responseSnippet: lastSnippet,
            attemptCount: attempt, triggeredBy: userId,
          })
          success = true
          break
        }

        console.warn(`[SAAS] intento ${attempt} ${res.status}: ${lastSnippet}`)
        await logAttempt(supabaseAdmin, {
          subaccountId: subRow.id, ghlLocationId: locationId, success: false,
          httpStatus: res.status, endpoint, errorMessage: `status ${res.status}`,
          responseSnippet: lastSnippet, attemptCount: attempt, triggeredBy: userId,
        })
        if (res.status === 401 || res.status === 403) break
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        console.warn(`[SAAS] intento ${attempt} network: ${msg}`)
      }
      if (attempt < 3) await new Promise((r) => setTimeout(r, attempt === 1 ? 3000 : 6000))
    }

    if (success) {
      await supabaseAdmin.from('ghl_subaccounts').update({ saas_enabled: true }).eq('id', subRow.id)
    }

    return new Response(JSON.stringify({
      success, saas_enabled: success, planId: planRes.id,
      lastStatus, lastSnippet,
    }), {
      status: success ? 200 : 502,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (error) {
    console.error('[FATAL] enable-subaccount-saas:', error)
    const message = error instanceof Error ? error.message : String(error)
    return new Response(JSON.stringify({ error: `Internal error: ${message}` }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
