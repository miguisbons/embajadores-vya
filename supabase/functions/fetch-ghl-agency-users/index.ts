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
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!

    // Parse request body
    const body = await req.json().catch(() => ({}))
    const searchEmail = body.email?.toLowerCase().trim()

    if (!searchEmail) {
      return new Response(
        JSON.stringify({ error: 'Email es requerido' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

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
    const { data: claimsData, error: claimsError } = await supabaseUser.auth.getUser(token)
    
    if (claimsError || !claimsData?.user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const requestingUserId = claimsData.user.id

    // Check if requesting user is owner
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)
    
    const { data: roleData, error: roleError } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', requestingUserId)
      .eq('role', 'owner')
      .maybeSingle()

    if (roleError || !roleData) {
      return new Response(
        JSON.stringify({ error: 'Solo el owner puede buscar usuarios de GHL' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if email is already registered in the platform
    const { data: existingProfile } = await supabaseAdmin
      .from('profiles')
      .select('email, ghl_user_id')
      .ilike('email', searchEmail)
      .maybeSingle()

    if (existingProfile) {
      return new Response(
        JSON.stringify({ 
          error: 'Este email ya está registrado en la plataforma',
          alreadyRegistered: true,
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get OAuth tokens
    const { data: tokenData, error: tokenError } = await supabaseAdmin
      .from('ghl_oauth_tokens')
      .select('*')
      .limit(1)
      .single()

    if (tokenError || !tokenData) {
      return new Response(
        JSON.stringify({ error: 'Conexión OAuth no establecida' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if token is expired and refresh if needed
    let accessToken = tokenData.access_token
    if (new Date(tokenData.expires_at) <= new Date()) {
      const refreshResponse = await refreshAccessToken(tokenData.refresh_token)
      if (!refreshResponse.success) {
        return new Response(
          JSON.stringify({ error: 'Error al refrescar token' }),
          { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
      accessToken = refreshResponse.access_token

      await supabaseAdmin
        .from('ghl_oauth_tokens')
        .update({
          access_token: refreshResponse.access_token,
          refresh_token: refreshResponse.refresh_token,
          expires_at: new Date(Date.now() + (refreshResponse.expires_in * 1000)).toISOString(),
        })
        .eq('id', tokenData.id)
    }

    const companyId = tokenData.company_id
    console.log('Searching for email:', searchEmail, 'in company:', companyId)

    // Use the company-level users endpoint with companyId in query params
    // This requires an agency-level token which is what we have
    const usersUrl = `https://services.leadconnectorhq.com/users/search?companyId=${companyId}&query=${encodeURIComponent(searchEmail)}&limit=10`
    
    console.log('Trying users/search endpoint...')
    let usersResponse = await fetch(usersUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Version': '2021-07-28',
        'Accept': 'application/json',
      },
    })

    // If search endpoint doesn't work, try the regular users endpoint
    if (!usersResponse.ok) {
      console.log('users/search failed, trying /users/ with companyId...')
      usersResponse = await fetch(
        `https://services.leadconnectorhq.com/users/?companyId=${companyId}&limit=100`,
        {
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Version': '2021-07-28',
            'Accept': 'application/json',
          },
        }
      )
    }

    if (!usersResponse.ok) {
      const errorText = await usersResponse.text()
      console.error('Failed to fetch company users:', errorText)
      
      return new Response(
        JSON.stringify({ 
          error: 'No se pudo acceder a los usuarios de GHL. Verifica los permisos de la aplicación OAuth.',
          details: errorText,
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const usersData = await usersResponse.json()
    const allUsers = usersData.users || []
    console.log('Found', allUsers.length, 'users from company endpoint')

    // Log all users for debugging
    for (const u of allUsers) {
      console.log('User:', u.email, 'type:', u.type, 'id:', u.id)
    }

    // Find the user by email - exclude only agency type (admin of the whole agency)
    const matchingUser = allUsers.find(
      (u: any) => u.email?.toLowerCase() === searchEmail && u.type !== 'agency'
    )

    if (!matchingUser) {
      console.log('User not found with email:', searchEmail)
      console.log('Available user emails:', allUsers.map((u: any) => `${u.email}(${u.type})`).join(', '))
      
      return new Response(
        JSON.stringify({ 
          success: true,
          found: false,
          message: 'No se encontró ningún usuario con ese email en GoHighLevel',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    console.log('Found user:', matchingUser.firstName, matchingUser.lastName, 'type:', matchingUser.type)

    // Get user's location IDs from their roles or permissions
    const userLocationIds: string[] = matchingUser.roles?.locationIds || matchingUser.permissions?.locationIds || []
    console.log('User location IDs:', userLocationIds)

    // Build locations info - try to get details from our DB first, then from GHL
    const { data: dbLocations } = await supabaseAdmin
      .from('ghl_subaccounts')
      .select('ghl_location_id, business_name')
      .in('ghl_location_id', userLocationIds)

    const dbLocationMap = new Map<string, string>()
    if (dbLocations) {
      for (const loc of dbLocations) {
        dbLocationMap.set(loc.ghl_location_id, loc.business_name)
      }
    }

    // For locations not in our DB, try to get names from GHL
    const missingLocationIds = userLocationIds.filter(id => !dbLocationMap.has(id))
    
    for (const locId of missingLocationIds) {
      try {
        const locResponse = await fetch(
          `https://services.leadconnectorhq.com/locations/${locId}`,
          {
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Version': '2021-07-28',
            },
          }
        )
        if (locResponse.ok) {
          const locData = await locResponse.json()
          if (locData.location?.name) {
            dbLocationMap.set(locId, locData.location.name)
          }
        }
      } catch (e) {
        console.log('Could not fetch location details for', locId)
      }
    }

    const matchingUserLocations = userLocationIds.map((locId: string) => ({
      id: locId,
      name: dbLocationMap.get(locId) || 'Subcuenta de GHL',
    }))

    console.log('User found with', matchingUserLocations.length, 'locations')

    return new Response(
      JSON.stringify({ 
        success: true,
        found: true,
        user: {
          id: matchingUser.id,
          firstName: matchingUser.firstName || '',
          lastName: matchingUser.lastName || '',
          email: matchingUser.email,
          phone: matchingUser.phone,
          locationIds: userLocationIds,
          locations: matchingUserLocations,
        },
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Search GHL user error:', error)
    return new Response(
      JSON.stringify({ error: 'Error interno del servidor' }),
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
    return { success: false, access_token: '', refresh_token: '', expires_in: 0 }
  }

  const data = await response.json()
  return {
    success: true,
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_in: data.expires_in,
  }
}
