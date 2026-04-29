import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const clientId = Deno.env.get('GHL_CLIENT_ID')
    const clientSecret = Deno.env.get('GHL_CLIENT_SECRET')

    if (!clientId || !clientSecret) {
      console.error('Missing GHL OAuth credentials')
      return new Response(
        JSON.stringify({ error: 'OAuth not configured' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // Get all tokens that will expire in the next 2 hours
    const twoHoursFromNow = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString()
    
    const { data: tokens, error: fetchError } = await supabase
      .from('ghl_oauth_tokens')
      .select('*')
      .lt('expires_at', twoHoursFromNow)

    if (fetchError) {
      console.error('Error fetching tokens:', fetchError)
      return new Response(
        JSON.stringify({ error: 'Failed to fetch tokens' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (!tokens || tokens.length === 0) {
      console.log('No tokens need refresh')
      return new Response(
        JSON.stringify({ message: 'No tokens need refresh', refreshed: 0 }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    console.log(`Found ${tokens.length} tokens to refresh`)

    let refreshedCount = 0
    let errorCount = 0

    for (const token of tokens) {
      try {
        // Refresh the token using GHL API
        const tokenResponse = await fetch('https://services.leadconnectorhq.com/oauth/token', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Accept': 'application/json',
          },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: 'refresh_token',
            refresh_token: token.refresh_token,
          }),
        })

        if (!tokenResponse.ok) {
          const errorText = await tokenResponse.text()
          console.error(`Failed to refresh token for ${token.id}:`, errorText)
          errorCount++
          continue
        }

        const tokenData = await tokenResponse.json()
        
        // Calculate new expiry time
        const expiresAt = new Date(Date.now() + (tokenData.expires_in * 1000)).toISOString()

        // Update token in database
        const { error: updateError } = await supabase
          .from('ghl_oauth_tokens')
          .update({
            access_token: tokenData.access_token,
            refresh_token: tokenData.refresh_token,
            expires_at: expiresAt,
          })
          .eq('id', token.id)

        if (updateError) {
          console.error(`Failed to update token ${token.id}:`, updateError)
          errorCount++
          continue
        }

        console.log(`Successfully refreshed token ${token.id}`)
        refreshedCount++
      } catch (err) {
        console.error(`Error refreshing token ${token.id}:`, err)
        errorCount++
      }
    }

    return new Response(
      JSON.stringify({ 
        message: 'Token refresh complete',
        refreshed: refreshedCount,
        errors: errorCount
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Refresh OAuth token error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
