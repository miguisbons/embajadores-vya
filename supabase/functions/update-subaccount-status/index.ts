import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface UpdateStatusRequest {
  locationId: string
  status: 'active' | 'paused'
}

async function refreshAccessToken(refreshToken: string) {
  const clientId = Deno.env.get('GHL_CLIENT_ID')
  const clientSecret = Deno.env.get('GHL_CLIENT_SECRET')

  const response = await fetch('https://services.leadconnectorhq.com/oauth/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Accept': 'application/json',
    },
    body: new URLSearchParams({
      client_id: clientId!,
      client_secret: clientSecret!,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  })

  if (!response.ok) {
    console.error('Refresh token failed:', await response.text())
    return { success: false as const }
  }

  const data = await response.json()
  return {
    success: true as const,
    access_token: data.access_token as string,
    refresh_token: data.refresh_token as string,
    expires_in: data.expires_in as number,
  }
}

async function callPause(
  token: string,
  locationId: string,
  paused: boolean,
  companyId: string,
) {
  return await fetch(
    `https://services.leadconnectorhq.com/saas-api/public-api/pause/${locationId}`,
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Version': '2021-04-15',
      },
      body: JSON.stringify({ paused, companyId }),
    },
  )
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    // Auth (use getUser, the stable pattern in this project)
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    })

    const { data: userData, error: userError } = await supabaseUser.auth.getUser()
    if (userError || !userData?.user) {
      console.error('Auth error:', userError)
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    const userId = userData.user.id

    const body: UpdateStatusRequest = await req.json()
    if (!body.locationId || !body.status) {
      return new Response(
        JSON.stringify({ error: 'Location ID and status are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }
    if (!['active', 'paused'].includes(body.status)) {
      return new Response(
        JSON.stringify({ error: 'Status must be "active" or "paused"' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    // Permission check: owner or owner of the subaccount
    const { data: userRoles } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', userId)

    const isOwner = userRoles?.some((r) => r.role === 'owner')

    const subaccountQuery = supabaseAdmin
      .from('ghl_subaccounts')
      .select('*')
      .eq('ghl_location_id', body.locationId)

    if (!isOwner) {
      subaccountQuery.eq('user_id', userId)
    }

    const { data: subaccountData } = await subaccountQuery.maybeSingle()

    if (!subaccountData) {
      return new Response(
        JSON.stringify({ error: 'Subaccount not found or you do not have permission to update it' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    // Centralized OAuth token (owner)
    const { data: tokenData, error: tokenError } = await supabaseAdmin
      .from('ghl_oauth_tokens')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (tokenError || !tokenData) {
      console.error('No OAuth tokens found:', tokenError)
      return new Response(
        JSON.stringify({ error: 'OAuth connection not established. Please contact the administrator.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      )
    }

    let accessToken = tokenData.access_token as string

    // Proactive refresh if expired
    if (new Date(tokenData.expires_at) <= new Date()) {
      const refreshed = await refreshAccessToken(tokenData.refresh_token)
      if (!refreshed.success) {
        return new Response(
          JSON.stringify({ error: 'Failed to refresh access token' }),
          { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
        )
      }
      accessToken = refreshed.access_token
      await supabaseAdmin
        .from('ghl_oauth_tokens')
        .update({
          access_token: refreshed.access_token,
          refresh_token: refreshed.refresh_token,
          expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
        })
        .eq('id', tokenData.id)
    }

    const shouldPause = body.status === 'paused'
    const companyId = tokenData.company_id as string
    const pit = Deno.env.get('GHL_AGENCY_PIT_TOKEN')

    console.log(
      `[pause] location=${body.locationId} paused=${shouldPause} company=${companyId} usingPit=${!!pit}`,
    )

    // Prefer PIT (Private Integration Token) — it has SaaS scopes; fall back to OAuth
    let ghlResponse: Response
    if (pit) {
      ghlResponse = await callPause(pit, body.locationId, shouldPause, companyId)
      if (ghlResponse.status === 401 || ghlResponse.status === 403) {
        console.log('[pause] PIT failed, falling back to OAuth token')
        ghlResponse = await callPause(accessToken, body.locationId, shouldPause, companyId)
      }
    } else {
      ghlResponse = await callPause(accessToken, body.locationId, shouldPause, companyId)
    }

    // Reactive refresh on 401 from GHL OAuth path, then retry once
    if (ghlResponse.status === 401 && !pit) {
      console.log('[pause] GHL returned 401, refreshing OAuth token and retrying once')
      const refreshed = await refreshAccessToken(tokenData.refresh_token)
      if (refreshed.success) {
        accessToken = refreshed.access_token
        await supabaseAdmin
          .from('ghl_oauth_tokens')
          .update({
            access_token: refreshed.access_token,
            refresh_token: refreshed.refresh_token,
            expires_at: new Date(Date.now() + refreshed.expires_in * 1000).toISOString(),
          })
          .eq('id', tokenData.id)
        ghlResponse = await callPause(accessToken, body.locationId, shouldPause, companyId)
      }
    }

    if (!ghlResponse.ok) {
      const errorText = await ghlResponse.text()
      console.error(`[pause] GHL ${ghlResponse.status}:`, errorText)

      let userMessage = 'Failed to update subaccount status'
      let reconnectRequired = false
      try {
        const errorData = JSON.parse(errorText)
        if (errorData.message) {
          userMessage = Array.isArray(errorData.message)
            ? errorData.message.join(', ')
            : errorData.message
        }
      } catch {
        // keep default
      }

      if (
        ghlResponse.status === 401 ||
        /Invalid locationId or accessToken does not have access/i.test(errorText) ||
        /Unauthorized/i.test(errorText)
      ) {
        userMessage = 'La conexión actual no tiene permisos para pausar o activar esta subcuenta. Reconecta la cuenta principal para renovar permisos.'
        reconnectRequired = true
      }

      return new Response(
        JSON.stringify({
          error: userMessage,
          providerStatus: ghlResponse.status,
          details: errorText,
          reconnectRequired,
        }),
        {
          status: ghlResponse.status === 401 || ghlResponse.status === 403 ? 502 : 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        },
      )
    }

    const { error: updateError } = await supabaseAdmin
      .from('ghl_subaccounts')
      .update({
        status: body.status,
        updated_at: new Date().toISOString(),
      })
      .eq('ghl_location_id', body.locationId)

    if (updateError) {
      console.error('Failed to update local database:', updateError)
    }

    await supabaseAdmin.from('owner_notifications').insert({
      type: 'subaccount_status_change',
      title: body.status === 'active' ? 'Subcuenta Activada' : 'Subcuenta Pausada',
      message: `La subcuenta "${subaccountData.business_name}" fue ${
        body.status === 'active' ? 'activada' : 'pausada'
      }`,
      metadata: {
        location_id: body.locationId,
        business_name: subaccountData.business_name,
        new_status: body.status,
        user_id: userId,
      },
    })

    let ghlData: unknown = null
    try {
      ghlData = await ghlResponse.json()
    } catch {
      // ignore non-JSON success body
    }

    const statusLabel = body.status === 'active' ? 'activada' : 'pausada'

    return new Response(
      JSON.stringify({
        success: true,
        message: `Subcuenta ${subaccountData.business_name} ${statusLabel} correctamente`,
        result: ghlData,
        newStatus: body.status,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  } catch (error) {
    console.error('[FATAL] Update subaccount status error:', error)
    const message = error instanceof Error ? error.message : String(error)
    return new Response(
      JSON.stringify({ error: `Internal error: ${message}` }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    )
  }
})
