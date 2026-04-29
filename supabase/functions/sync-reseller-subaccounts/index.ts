import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface SyncRequest {
  resellerEmail: string
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!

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
        JSON.stringify({ error: 'Solo el owner puede sincronizar subcuentas' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get request body
    const body: SyncRequest = await req.json()
    const resellerEmail = body.resellerEmail?.toLowerCase().trim()

    if (!resellerEmail) {
      return new Response(
        JSON.stringify({ error: 'Email del revendedor es requerido' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get the reseller's profile
    const { data: resellerProfile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('user_id, email, first_name, last_name, ghl_user_id')
      .ilike('email', resellerEmail)
      .maybeSingle()

    if (profileError || !resellerProfile) {
      return new Response(
        JSON.stringify({ error: 'Revendedor no encontrado en la plataforma' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Check if user is actually a reseller
    const { data: roleCheck } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', resellerProfile.user_id)
      .eq('role', 'reseller')
      .maybeSingle()

    if (!roleCheck) {
      return new Response(
        JSON.stringify({ error: 'Este usuario no es un revendedor' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (!resellerProfile.ghl_user_id) {
      return new Response(
        JSON.stringify({ error: 'Este revendedor no tiene un usuario de GHL vinculado' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    console.log(`Syncing subaccounts for reseller: ${resellerEmail} (GHL User ID: ${resellerProfile.ghl_user_id})`)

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

    // Fetch the GHL user to get their locationIds
    const ghlUserId = resellerProfile.ghl_user_id
    console.log(`Fetching GHL user ${ghlUserId}...`)

    const userResponse = await fetch(
      `https://services.leadconnectorhq.com/users/${ghlUserId}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Version': '2021-07-28',
          'Accept': 'application/json',
        },
      }
    )

    if (!userResponse.ok) {
      const errorText = await userResponse.text()
      console.error('Failed to fetch GHL user:', errorText)
      return new Response(
        JSON.stringify({ error: 'No se pudo obtener el usuario de GHL', details: errorText }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const ghlUser = await userResponse.json()
    const locationIds: string[] = ghlUser.roles?.locationIds || ghlUser.permissions?.locationIds || []
    console.log(`GHL user has ${locationIds.length} locations:`, locationIds)

    // Get existing subaccounts for this reseller
    const { data: existingSubaccounts } = await supabaseAdmin
      .from('ghl_subaccounts')
      .select('ghl_location_id')
      .eq('user_id', resellerProfile.user_id)

    const existingIds = new Set(existingSubaccounts?.map(s => s.ghl_location_id) || [])
    console.log(`Reseller already has ${existingIds.size} subaccounts in DB`)

    // Find new locations to sync (not yet owned by this reseller)
    const newLocationIds = locationIds.filter(id => !existingIds.has(id))
    console.log(`Found ${newLocationIds.length} new locations to sync`)

    // Check which of those already exist globally (assigned to other users)
    const { data: globalExisting } = await supabaseAdmin
      .from('ghl_subaccounts')
      .select('id, ghl_location_id, user_id')
      .in('ghl_location_id', newLocationIds.length > 0 ? newLocationIds : ['__none__'])

    const globalMap = new Map(
      (globalExisting || []).map(s => [s.ghl_location_id, { id: s.id, user_id: s.user_id }])
    )

    const importedLocations: { id: string; name: string }[] = []
    const reassignedLocations: { id: string; name: string; previousUserId: string }[] = []
    
    for (const locationId of newLocationIds) {
      try {
        const existingGlobal = globalMap.get(locationId)

        // If already assigned to another user, reassign via UPDATE
        if (existingGlobal && existingGlobal.user_id !== resellerProfile.user_id) {
          const { error: updateError } = await supabaseAdmin
            .from('ghl_subaccounts')
            .update({ user_id: resellerProfile.user_id })
            .eq('id', existingGlobal.id)

          if (updateError) {
            console.error(`Error reassigning location ${locationId}:`, updateError)
          } else {
            // Fetch name for reporting
            const { data: locRow } = await supabaseAdmin
              .from('ghl_subaccounts')
              .select('business_name')
              .eq('id', existingGlobal.id)
              .single()
            const name = locRow?.business_name || locationId
            reassignedLocations.push({ id: locationId, name, previousUserId: existingGlobal.user_id })
            console.log(`Reassigned location ${name} from user ${existingGlobal.user_id} to ${resellerProfile.user_id}`)
          }
          continue
        }

        // If it already exists for this user somehow, skip
        if (existingGlobal) continue

        // New location — fetch from GHL and insert
        const locResponse = await fetch(
          `https://services.leadconnectorhq.com/locations/${locationId}`,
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

          const { error: insertError } = await supabaseAdmin
            .from('ghl_subaccounts')
            .insert({
              user_id: resellerProfile.user_id,
              ghl_location_id: locationId,
              business_name: loc.name || 'Sin nombre',
              email: loc.email || resellerEmail,
              phone: loc.phone || null,
              address: loc.address || null,
              city: loc.city || null,
              state: loc.state || null,
              country: loc.country || 'US',
              timezone: loc.timezone || 'America/New_York',
              status: 'active',
            })

          if (insertError) {
            console.error(`Error inserting location ${locationId}:`, insertError)
          } else {
            importedLocations.push({ id: locationId, name: loc.name || locationId })
            console.log(`Synced location: ${loc.name}`)
          }
        }
      } catch (e) {
        console.error(`Error fetching/syncing location ${locationId}:`, e)
      }
    }

    const totalSynced = importedLocations.length + reassignedLocations.length

    // Create notification if any subaccounts were synced or reassigned
    if (totalSynced > 0) {
      const parts: string[] = []
      if (importedLocations.length > 0) parts.push(`${importedLocations.length} nuevas`)
      if (reassignedLocations.length > 0) parts.push(`${reassignedLocations.length} reasignadas`)

      await supabaseAdmin
        .from('owner_notifications')
        .insert({
          type: 'subaccounts_synced',
          title: 'Subcuentas sincronizadas',
          message: `Se sincronizaron ${parts.join(' y ')} subcuentas para ${resellerProfile.first_name} ${resellerProfile.last_name} (${resellerEmail})`,
          metadata: {
            reseller_id: resellerProfile.user_id,
            synced_locations: importedLocations,
            reassigned_locations: reassignedLocations,
          },
        })
    }

    console.log(`Sync complete: ${importedLocations.length} new, ${reassignedLocations.length} reassigned`)

    return new Response(
      JSON.stringify({ 
        success: true,
        reseller: {
          email: resellerEmail,
          name: `${resellerProfile.first_name} ${resellerProfile.last_name}`,
        },
        syncedCount: importedLocations.length,
        reassignedCount: reassignedLocations.length,
        syncedLocations: importedLocations,
        reassignedLocations: reassignedLocations,
        totalLocationsInGhl: locationIds.length,
        existingInDb: existingIds.size,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Sync reseller subaccounts error:', error)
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
