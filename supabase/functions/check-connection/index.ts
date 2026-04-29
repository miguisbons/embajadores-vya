import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

async function tryRefreshToken(supabase: any, tokenData: any): Promise<{ success: boolean; newAccessToken?: string }> {
  try {
    const clientId = Deno.env.get('GHL_CLIENT_ID')!
    const clientSecret = Deno.env.get('GHL_CLIENT_SECRET')!

    const refreshRes = await fetch('https://services.leadconnectorhq.com/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: tokenData.refresh_token,
      }),
    })

    if (!refreshRes.ok) {
      console.error('Token refresh failed:', await refreshRes.text())
      return { success: false }
    }

    const refreshData = await refreshRes.json()
    const newExpiresAt = new Date(Date.now() + refreshData.expires_in * 1000).toISOString()

    await supabase.from('ghl_oauth_tokens').update({
      access_token: refreshData.access_token,
      refresh_token: refreshData.refresh_token,
      expires_at: newExpiresAt,
    }).eq('id', tokenData.id)

    console.log('Token refreshed successfully')
    return { success: true, newAccessToken: refreshData.access_token }
  } catch (err) {
    console.error('Token refresh error:', err)
    return { success: false }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    const supabase = createClient(supabaseUrl, supabaseServiceKey)
    
    const { data: tokens, error } = await supabase
      .from('ghl_oauth_tokens')
      .select('id, company_id, access_token, refresh_token, expires_at, user_id')
      .limit(1)
      .single()

    if (error || !tokens) {
      return new Response(
        JSON.stringify({ connected: false }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if the token belongs to an owner
    const { data: isOwner } = await supabase.rpc('has_role', {
      _user_id: tokens.user_id,
      _role: 'owner',
    })

    // If token is expired, try to refresh it first
    const isExpired = new Date(tokens.expires_at) <= new Date()
    
    let accessToken = tokens.access_token

    if (isExpired) {
      console.log('Token expired, attempting refresh...')
      const refreshResult = await tryRefreshToken(supabase, tokens)
      if (!refreshResult.success) {
        return new Response(
          JSON.stringify({ connected: false }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      accessToken = refreshResult.newAccessToken!
    }

    // Validate token with GHL API
    const validationResponse = await fetch('https://services.leadconnectorhq.com/companies/' + tokens.company_id, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Accept': 'application/json',
        'Version': '2021-07-28',
      },
    })

    console.log('Token validation response status:', validationResponse.status)

    // If token is invalid, try refresh before giving up
    if (validationResponse.status === 401 || validationResponse.status === 403) {
      console.log('Token validation failed, attempting refresh...')
      const refreshResult = await tryRefreshToken(supabase, tokens)

      if (!refreshResult.success) {
        console.log('Refresh also failed, marking as disconnected')
        return new Response(
          JSON.stringify({ connected: false }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      return new Response(
        JSON.stringify({
          connected: true,
          companyId: tokens.company_id,
          expiresAt: tokens.expires_at,
          isOwnerToken: isOwner === true,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    return new Response(
      JSON.stringify({
        connected: true,
        companyId: tokens.company_id,
        expiresAt: tokens.expires_at,
        isOwnerToken: isOwner === true,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Check connection error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
