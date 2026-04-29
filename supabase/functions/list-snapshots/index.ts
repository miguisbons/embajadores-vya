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

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    // Get OAuth tokens from database
    const { data: tokenData, error: tokenError } = await supabaseAdmin
      .from('ghl_oauth_tokens')
      .select('*')
      .limit(1)
      .single()

    if (tokenError || !tokenData) {
      return new Response(
        JSON.stringify({ error: 'OAuth connection not established' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if token is expired and refresh if needed
    let accessToken = tokenData.access_token
    if (new Date(tokenData.expires_at) <= new Date()) {
      const clientId = Deno.env.get('GHL_CLIENT_ID')!
      const clientSecret = Deno.env.get('GHL_CLIENT_SECRET')!

      const refreshResponse = await fetch('https://services.leadconnectorhq.com/oauth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: 'refresh_token',
          refresh_token: tokenData.refresh_token,
        }),
      })

      if (!refreshResponse.ok) {
        return new Response(
          JSON.stringify({ error: 'Failed to refresh access token' }),
          { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const refreshData = await refreshResponse.json()
      accessToken = refreshData.access_token

      await supabaseAdmin
        .from('ghl_oauth_tokens')
        .update({
          access_token: refreshData.access_token,
          refresh_token: refreshData.refresh_token,
          expires_at: new Date(Date.now() + (refreshData.expires_in * 1000)).toISOString(),
        })
        .eq('id', tokenData.id)
    }

    // Fetch snapshots from GHL
    const snapshotsResponse = await fetch(
      `https://services.leadconnectorhq.com/snapshots/?companyId=${tokenData.company_id}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Version': '2021-07-28',
        },
      }
    )

    if (!snapshotsResponse.ok) {
      const errorText = await snapshotsResponse.text()
      console.error('Failed to fetch snapshots:', errorText)
      return new Response(
        JSON.stringify({ error: 'Failed to fetch snapshots', snapshots: [] }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const snapshotsData = await snapshotsResponse.json()
    const snapshots = (snapshotsData.snapshots || snapshotsData.data || []).map((s: any) => ({
      id: s.id,
      name: s.name,
    }))

    return new Response(
      JSON.stringify({ snapshots }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('List snapshots error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', snapshots: [] }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
