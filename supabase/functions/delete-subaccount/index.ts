import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface DeleteSubaccountRequest {
  locationId: string
  deleteTwilioAccount?: boolean
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    // Verify user authentication
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } }
    })

    const token = authHeader.replace('Bearer ', '')
    const { data: claimsData, error: claimsError } = await supabaseUser.auth.getClaims(token)
    
    if (claimsError || !claimsData?.claims) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const userId = claimsData.claims.sub

    // Get request body
    const body: DeleteSubaccountRequest = await req.json()
    
    if (!body.locationId) {
      return new Response(
        JSON.stringify({ error: 'Location ID is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get centralized OAuth tokens from database (owner's tokens)
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)
    
    const { data: tokenData, error: tokenError } = await supabaseAdmin
      .from('ghl_oauth_tokens')
      .select('*')
      .limit(1)
      .maybeSingle()

    if (tokenError || !tokenData) {
      console.error('No OAuth tokens found:', tokenError)
      return new Response(
        JSON.stringify({ error: 'OAuth connection not established. Platform owner needs to connect first.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Verify the subaccount belongs to this user
    const { data: subaccountData } = await supabaseAdmin
      .from('ghl_subaccounts')
      .select('*')
      .eq('ghl_location_id', body.locationId)
      .eq('user_id', userId)
      .maybeSingle()

    if (!subaccountData) {
      return new Response(
        JSON.stringify({ error: 'Subaccount not found or you do not have permission to delete it' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if token is expired and refresh if needed
    let accessToken = tokenData.access_token
    if (new Date(tokenData.expires_at) <= new Date()) {
      const refreshResponse = await refreshAccessToken(tokenData.refresh_token)
      if (!refreshResponse.success) {
        return new Response(
          JSON.stringify({ error: 'Failed to refresh access token' }),
          { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      accessToken = refreshResponse.access_token

      // Update tokens in database
      await supabaseAdmin
        .from('ghl_oauth_tokens')
        .update({
          access_token: refreshResponse.access_token,
          refresh_token: refreshResponse.refresh_token,
          expires_at: new Date(Date.now() + (refreshResponse.expires_in * 1000)).toISOString(),
        })
        .eq('id', tokenData.id)
    }

    // Delete subaccount in GHL
    const deleteTwilio = body.deleteTwilioAccount ? 'true' : 'false'
    const ghlResponse = await fetch(
      `https://services.leadconnectorhq.com/locations/${body.locationId}?deleteTwilioAccount=${deleteTwilio}`,
      {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Version': '2021-07-28',
          'Accept': 'application/json',
        },
      }
    )

    if (!ghlResponse.ok) {
      const errorText = await ghlResponse.text()
      console.error('Failed to delete subaccount in GHL:', errorText)
      
      let userMessage = 'Failed to delete subaccount'
      try {
        const errorData = JSON.parse(errorText)
        if (errorData.message) {
          userMessage = errorData.message
        }
      } catch {
        // Keep default message
      }
      
      return new Response(
        JSON.stringify({ error: userMessage, details: errorText }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Delete from our database
    await supabaseAdmin
      .from('ghl_subaccounts')
      .delete()
      .eq('ghl_location_id', body.locationId)
      .eq('user_id', userId)

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: `Subaccount ${subaccountData.business_name} scheduled for deletion. Note: GHL has a 24-hour grace period before permanent deletion.`
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Delete subaccount error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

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
    return { success: false }
  }

  const data = await response.json()
  return {
    success: true,
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_in: data.expires_in,
  }
}
