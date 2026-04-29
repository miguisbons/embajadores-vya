import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

/**
 * Activa SaaS Mode (refacturación) en una location de GHL.
 *
 * Endpoint correcto (no deprecado):
 *   POST https://services.leadconnectorhq.com/saas/bulk-enable-saas/{companyId}
 *   Header: Version: 2023-02-21
 *   Auth:   Bearer <PIT>  (Agency Private Integration Token con scope saas/*)
 *   Body:   { locationIds: [id], isSaaSV2: true, saasPlanId, ... }
 *
 * Para obtener un saasPlanId válido:
 *   GET https://services.leadconnectorhq.com/saas/agency/plans?companyId=...
 *
 * Estrategia:
 *  - Primer intento: cargar planes y usar el primero (default agency plan).
 *  - 3 reintentos con backoff (3s, 6s).
 *  - 200/201/409 = éxito.
 *  - Cada intento se registra en `saas_activation_attempts`.
 */

export interface EnableSaasOptions {
  subaccountId?: string
  source: 'create-subaccount' | 'hotmart-webhook' | 'hotmart-reseller-webhook' | 'manual-retry' | 'unknown'
  triggeredBy?: string
}

export interface EnableSaasResult {
  success: boolean
  error?: string
}

const SAAS_BASE = 'https://services.leadconnectorhq.com'

function buildHeaders(pitToken: string): HeadersInit {
  return {
    'Authorization': `Bearer ${pitToken}`,
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    'Version': '2023-02-21',
  }
}

async function logAttempt(args: {
  subaccountId?: string
  ghlLocationId: string
  success: boolean
  httpStatus?: number
  endpoint?: string
  errorMessage?: string
  responseSnippet?: string
  attemptCount: number
  source: string
  triggeredBy?: string
}) {
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin = createClient(supabaseUrl, supabaseServiceKey)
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
      source: args.source,
      triggered_by: args.triggeredBy ?? null,
    })
  } catch (err) {
    console.error('[SAAS][log] failed:', err)
  }
}

async function fetchFirstSaasPlanId(pitToken: string, companyId: string): Promise<string | null> {
  const candidates = [
    `${SAAS_BASE}/saas/agency-plans/${companyId}`,
    `${SAAS_BASE}/saas/agency/plans?companyId=${companyId}`,
  ]
  for (const url of candidates) {
    try {
      const res = await fetch(url, { headers: buildHeaders(pitToken) })
      const text = await res.text().catch(() => '')
      if (!res.ok) {
        console.warn(`[SAAS][plans] ${url} -> ${res.status}: ${text.slice(0, 200)}`)
        continue
      }
      const json = JSON.parse(text)
      const plans = Array.isArray(json) ? json : (json.plans || json.data || [])
      if (plans.length > 0) {
        const plan = plans[0]
        const id = plan._id || plan.id || plan.planId || plan.saasPlanId
        if (id) {
          console.log(`[SAAS][plans] usando plan ${id}`)
          return id
        }
      }
    } catch (err) {
      console.warn(`[SAAS][plans] ${url} error:`, err)
    }
  }
  return null
}

export async function enableSaasMode(
  _accessTokenIgnored: string | null,
  companyId: string,
  locationId: string,
  opts: EnableSaasOptions = { source: 'unknown' },
): Promise<EnableSaasResult> {
  const pitToken = Deno.env.get('GHL_AGENCY_PIT_TOKEN')
  if (!pitToken) {
    const msg = 'GHL_AGENCY_PIT_TOKEN no configurado'
    console.error(`[SAAS] ${msg}`)
    await logAttempt({
      subaccountId: opts.subaccountId,
      ghlLocationId: locationId,
      success: false,
      attemptCount: 1,
      source: opts.source,
      triggeredBy: opts.triggeredBy,
      errorMessage: msg,
    })
    return { success: false, error: msg }
  }

  // 1) Obtener un saasPlanId válido (default agency plan)
  const saasPlanId = await fetchFirstSaasPlanId(pitToken, companyId)
  if (!saasPlanId) {
    const msg = 'No se pudo obtener saasPlanId desde GHL (verifica scope saas/* y planes existentes)'
    console.error(`[SAAS] ${msg}`)
    await logAttempt({
      subaccountId: opts.subaccountId,
      ghlLocationId: locationId,
      success: false,
      attemptCount: 1,
      source: opts.source,
      triggeredBy: opts.triggeredBy,
      errorMessage: msg,
    })
    return { success: false, error: msg }
  }

  // 2) Llamar bulk-enable-saas
  const endpoint = `${SAAS_BASE}/saas/bulk-enable-saas/${companyId}`
  const body = {
    locationIds: [locationId],
    isSaaSV2: true,
    saasPlanId,
  }

  let lastStatus = 0
  let lastSnippet = ''

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: buildHeaders(pitToken),
        body: JSON.stringify(body),
      })
      const text = await res.text().catch(() => '')
      lastStatus = res.status
      lastSnippet = text.slice(0, 500)

      if (res.ok || res.status === 201 || res.status === 409) {
        console.log(`[SAAS] ✓ Activado en ${locationId} (intento ${attempt}, status ${res.status})`)
        await logAttempt({
          subaccountId: opts.subaccountId,
          ghlLocationId: locationId,
          success: true,
          httpStatus: res.status,
          endpoint,
          responseSnippet: lastSnippet,
          attemptCount: attempt,
          source: opts.source,
          triggeredBy: opts.triggeredBy,
        })
        return { success: true }
      }

      console.warn(`[SAAS] intento ${attempt} falló (${res.status}): ${lastSnippet}`)
      await logAttempt({
        subaccountId: opts.subaccountId,
        ghlLocationId: locationId,
        success: false,
        httpStatus: res.status,
        endpoint,
        errorMessage: `status ${res.status}`,
        responseSnippet: lastSnippet,
        attemptCount: attempt,
        source: opts.source,
        triggeredBy: opts.triggeredBy,
      })

      // Auth error: no sirve reintentar
      if (res.status === 401 || res.status === 403) {
        return { success: false, error: `Auth error ${res.status}: ${lastSnippet}` }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn(`[SAAS] intento ${attempt} network error: ${msg}`)
      await logAttempt({
        subaccountId: opts.subaccountId,
        ghlLocationId: locationId,
        success: false,
        endpoint,
        errorMessage: `network: ${msg}`,
        attemptCount: attempt,
        source: opts.source,
        triggeredBy: opts.triggeredBy,
      })
    }

    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, attempt === 1 ? 3000 : 6000))
    }
  }

  const errMsg = `last status ${lastStatus}: ${lastSnippet.slice(0, 200)}`
  console.error(`[SAAS] ✗ Falló activación en ${locationId} tras 3 intentos. ${errMsg}`)
  return { success: false, error: errMsg }
}
