// Admin-only utility: create a test subaccount AS another user (e.g. a reseller)
// to validate the SaaS activation flow end-to-end.
// Only callable by users with role 'owner'.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { enableSaasMode } from '../_shared/ghl-saas.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

async function refreshAccessToken(refreshToken: string) {
  const clientId = Deno.env.get('GHL_CLIENT_ID')
  const clientSecret = Deno.env.get('GHL_CLIENT_SECRET')
  const response = await fetch('https://services.leadconnectorhq.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
    body: new URLSearchParams({
      client_id: clientId!, client_secret: clientSecret!,
      grant_type: 'refresh_token', refresh_token: refreshToken,
    }),
  })
  if (!response.ok) return { success: false } as const
  const data = await response.json()
  return {
    success: true,
    access_token: data.access_token as string,
    refresh_token: data.refresh_token as string,
    expires_in: data.expires_in as number,
  } as const
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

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
    const callerId = userData.user.id

    const admin = createClient(supabaseUrl, supabaseServiceKey)

    const { data: ownerRole } = await admin
      .from('user_roles')
      .select('role').eq('user_id', callerId).eq('role', 'owner').maybeSingle()
    if (!ownerRole) {
      return new Response(JSON.stringify({ error: 'Forbidden — only owner' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const body = await req.json().catch(() => ({})) as {
      asResellerEmail?: string
      businessName?: string
      email?: string
    }

    const asResellerEmail = body.asResellerEmail || 'pitllocuo@gmail.com'
    const ts = Date.now()
    const businessName = body.businessName || `Test SaaS ${ts}`
    const subEmail = body.email || `saas-test-${ts}@example.com`

    const { data: resellerProfile, error: rpErr } = await admin
      .from('profiles')
      .select('user_id, first_name, last_name, email')
      .eq('email', asResellerEmail)
      .maybeSingle()
    if (rpErr || !resellerProfile) {
      return new Response(JSON.stringify({ error: `Reseller not found: ${asResellerEmail}` }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }
    const resellerUserId = resellerProfile.user_id

    const { data: tokenData, error: tokenErr } = await admin
      .from('ghl_oauth_tokens').select('*').order('updated_at', { ascending: false }).limit(1).maybeSingle()
    if (tokenErr || !tokenData) {
      return new Response(JSON.stringify({ error: 'No GHL token' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    let accessToken = tokenData.access_token
    if (new Date(tokenData.expires_at) <= new Date()) {
      const refreshed = await refreshAccessToken(tokenData.refresh_token)
      if (!refreshed.success) {
        return new Response(JSON.stringify({ error: 'Failed to refresh GHL token' }), {
          status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      accessToken = refreshed.access_token
      await admin.from('ghl_oauth_tokens').update({
        access_token: refreshed.access_token,
        refresh_token: refreshed.refresh_token,
        expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
      }).eq('id', tokenData.id)
    }

    const companyId = tokenData.company_id

    const locationPayload = {
      companyId,
      name: businessName,
      email: subEmail,
      phone: '+13105551234',
      address: '123 Test St',
      city: 'Miami',
      state: 'FL',
      country: 'US',
      timezone: 'America/New_York',
      website: '',
      postalCode: '33101',
    }

    const locRes = await fetch('https://services.leadconnectorhq.com/locations/', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
      },
      body: JSON.stringify(locationPayload),
    })

    if (!locRes.ok) {
      const errText = await locRes.text()
      return new Response(JSON.stringify({ error: 'Failed to create location', status: locRes.status, details: errText }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const locData = await locRes.json()
    const locationId = locData.location?.id || locData.id

    await new Promise((r) => setTimeout(r, 3000))

    const saasResult = await enableSaasMode(accessToken, companyId, locationId, {
      source: 'manual-retry',
      triggeredBy: callerId,
    })

    const { data: insertData, error: insertErr } = await admin.from('ghl_subaccounts').insert({
      user_id: resellerUserId,
      ghl_location_id: locationId,
      business_name: businessName,
      email: subEmail,
      phone: '+13105551234',
      address: '123 Test St',
      city: 'Miami',
      state: 'FL',
      country: 'US',
      timezone: 'America/New_York',
      status: 'active',
      saas_enabled: saasResult.success,
    }).select().single()

    if (insertErr) {
      return new Response(JSON.stringify({
        error: 'Created in GHL but failed to store',
        locationId,
        saas: saasResult,
        dbError: insertErr.message,
      }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    return new Response(JSON.stringify({
      success: true,
      locationId,
      subaccountId: insertData.id,
      assignedTo: { userId: resellerUserId, email: asResellerEmail },
      saas: saasResult,
    }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return new Response(JSON.stringify({ error: `Internal error: ${msg}` }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
