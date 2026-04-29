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

    const { data: userData, error: userError } = await supabaseUser.auth.getUser()
    
    if (userError || !userData?.user) {
      console.error('Auth error:', userError)
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const userId = userData.user.id

    // Get OAuth tokens from database (use owner's token, not filtered by user)
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)
    
    const { data: tokenData, error: tokenError } = await supabaseAdmin
      .from('ghl_oauth_tokens')
      .select('*')
      .limit(1)
      .single()

    if (tokenError || !tokenData) {
      console.error('No OAuth tokens found:', tokenError)
      return new Response(
        JSON.stringify({ error: 'OAuth connection not established. Please connect your account first.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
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

    // Check if user is a reseller and get their GHL user ID
    const { data: roleData } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', userId)
      .eq('role', 'reseller')
      .maybeSingle()

    const isReseller = !!roleData

    let ghlLocations: any[] = []

    if (isReseller) {
      // For resellers: ONLY refresh data for their EXISTING subaccounts in the platform DB
      // Do NOT import new locations from GHL — resellers see ALL agency locations in GHL
      // but should only manage the ones created for them through the platform.
      
      const { data: existingSubaccounts } = await supabaseAdmin
        .from('ghl_subaccounts')
        .select('*')
        .eq('user_id', userId)

      if (!existingSubaccounts || existingSubaccounts.length === 0) {
        return new Response(
          JSON.stringify({ 
            success: true, 
            subaccounts: [],
            synced: 0,
            message: 'No tienes subcuentas registradas en la plataforma.',
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      console.log(`Reseller has ${existingSubaccounts.length} subaccounts in DB, refreshing data from GHL...`)

      // Refresh each existing subaccount's data from GHL
      let refreshed = 0
      for (const sub of existingSubaccounts) {
        try {
          const locResponse = await fetch(
            `https://services.leadconnectorhq.com/locations/${sub.ghl_location_id}`,
            {
              headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Version': '2021-07-28',
              },
            }
          )
          if (locResponse.ok) {
            const locData = await locResponse.json()
            const loc = locData.location || locData

            await supabaseAdmin
              .from('ghl_subaccounts')
              .update({
                business_name: loc.name || sub.business_name,
                phone: loc.phone || sub.phone,
                address: loc.address || sub.address,
                city: loc.city || sub.city,
                state: loc.state || sub.state,
                country: loc.country || sub.country,
                timezone: loc.timezone || sub.timezone,
              })
              .eq('id', sub.id)

            refreshed++
          }
        } catch (e) {
          console.error(`Error refreshing location ${sub.ghl_location_id}:`, e)
        }
      }

      console.log(`Refreshed ${refreshed}/${existingSubaccounts.length} subaccounts`)

      // Return updated list
      const { data: allSubaccounts } = await supabaseAdmin
        .from('ghl_subaccounts')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })

      return new Response(
        JSON.stringify({ 
          success: true, 
          subaccounts: allSubaccounts || [],
          synced: 0,
          refreshed,
          message: `Se actualizaron los datos de ${refreshed} subcuentas desde GHL.`,
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    } else {
      // For owners: fetch all company locations
      const ghlResponse = await fetch(
        `https://services.leadconnectorhq.com/locations/search?companyId=${tokenData.company_id}&limit=100`,
        {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Version': '2021-07-28',
            'Accept': 'application/json',
          },
        }
      )

      if (!ghlResponse.ok) {
        const errorText = await ghlResponse.text()
        console.error('Failed to fetch locations from GHL:', errorText)
        return new Response(
          JSON.stringify({ error: 'Failed to fetch locations from GHL', details: errorText }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const ghlData = await ghlResponse.json()
      ghlLocations = ghlData.locations || []
    }

    console.log(`Total GHL locations to sync: ${ghlLocations.length}`)

    // Get existing subaccounts from our database (owner flow only)
    const { data: existingSubaccounts } = await supabaseAdmin
      .from('ghl_subaccounts')
      .select('ghl_location_id')
      .eq('user_id', userId)

    const existingIds = new Set(existingSubaccounts?.map(s => s.ghl_location_id) || [])

    // Sync new locations to our database
    const newLocations = ghlLocations.filter((loc: any) => !existingIds.has(loc.id))
    
    if (newLocations.length > 0) {
      const toInsert = newLocations.map((loc: any) => ({
        user_id: userId,
        ghl_location_id: loc.id,
        business_name: loc.name || 'Unknown',
        email: loc.email || '',
        phone: loc.phone || null,
        address: loc.address || null,
        city: loc.city || null,
        state: loc.state || null,
        country: loc.country || 'US',
        timezone: loc.timezone || 'America/New_York',
        status: 'active',
      }))

      // Use insert instead of upsert to avoid overwriting other users' subaccounts
      for (const record of toInsert) {
        const { data: existing } = await supabaseAdmin
          .from('ghl_subaccounts')
          .select('id')
          .eq('ghl_location_id', record.ghl_location_id)
          .maybeSingle()
        
        if (!existing) {
          await supabaseAdmin.from('ghl_subaccounts').insert(record)
        }
      }
    }

    // Return combined list
    const { data: allSubaccounts } = await supabaseAdmin
      .from('ghl_subaccounts')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })

    return new Response(
      JSON.stringify({ 
        success: true, 
        subaccounts: allSubaccounts || [],
        ghlLocations: ghlLocations,
        synced: newLocations.length,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Sync subaccounts error:', error)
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
