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

    // Verify user is owner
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

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    // Check owner role
    const { data: roleData } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', userData.user.id)
      .eq('role', 'owner')
      .maybeSingle()

    if (!roleData) {
      return new Response(JSON.stringify({ error: 'Solo el owner puede ejecutar esta herramienta' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Get OAuth tokens
    const { data: tokenData, error: tokenError } = await supabaseAdmin
      .from('ghl_oauth_tokens')
      .select('*')
      .limit(1)
      .single()

    if (tokenError || !tokenData) {
      return new Response(JSON.stringify({ error: 'OAuth not connected' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    let accessToken = tokenData.access_token
    if (new Date(tokenData.expires_at) <= new Date()) {
      const refreshed = await refreshAccessToken(tokenData.refresh_token)
      if (!refreshed.success) {
        return new Response(JSON.stringify({ error: 'Failed to refresh token' }), {
          status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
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

    // Step 1: Fetch current Backstage menu link from GHL
    const listResponse = await fetch('https://services.leadconnectorhq.com/custom-menus/', {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
      },
    })

    if (!listResponse.ok) {
      return new Response(JSON.stringify({ error: 'Failed to fetch custom menus from GHL' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const listData = await listResponse.json()
    const menus = listData.customMenus || listData.customMenuLinks || listData.links || listData.data || listData.menus || (Array.isArray(listData) ? listData : [])
    const menuArray = Array.isArray(menus) ? menus : []

    // Find main Backstage link
    const backstageMenus = menuArray.filter(
      (m: any) => m.title === 'Backstage' && m.url === 'https://vya.lovable.app'
    )
    const existing = backstageMenus.length > 1
      ? backstageMenus.reduce((best: any, m: any) =>
          (m.locations?.length || 0) > (best.locations?.length || 0) ? m : best
        )
      : backstageMenus[0]

    if (!existing) {
      return new Response(JSON.stringify({ error: 'No Backstage menu link found', menus: menuArray.length }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const currentLocations: string[] = existing.locations || []
    console.log(`Current Backstage menu has ${currentLocations.length} locations`)

    // Step 2: Query DB for each reseller's base location (oldest per user_id)
    // Get all reseller user_ids
    const { data: resellerRoles } = await supabaseAdmin
      .from('user_roles')
      .select('user_id')
      .eq('role', 'reseller')

    const resellerUserIds = (resellerRoles || []).map((r: any) => r.user_id)
    console.log(`Found ${resellerUserIds.length} resellers`)

    if (resellerUserIds.length === 0) {
      return new Response(JSON.stringify({ error: 'No resellers found' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // For each reseller, get their oldest subaccount (base location)
    const baseLocationIds: string[] = []
    for (const userId of resellerUserIds) {
      const { data: subaccounts } = await supabaseAdmin
        .from('ghl_subaccounts')
        .select('ghl_location_id')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .limit(1)

      if (subaccounts && subaccounts.length > 0) {
        baseLocationIds.push(subaccounts[0].ghl_location_id)
      }
    }

    console.log(`Found ${baseLocationIds.length} base locations for resellers`)

    // Step 3: Rebuild locations array with ONLY base locations
    const removedCount = currentLocations.length - baseLocationIds.length
    const removedLocations = currentLocations.filter(loc => !baseLocationIds.includes(loc))

    console.log(`Will keep ${baseLocationIds.length} locations, removing ${removedLocations.length}`)

    // Step 4: PUT updated menu link
    const updateResponse = await fetch(`https://services.leadconnectorhq.com/custom-menus/${existing.id}`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
      },
      body: JSON.stringify({
        title: existing.title,
        url: existing.url,
        icon: existing.icon || { name: 'link', fontFamily: 'fas' },
        showOnCompany: existing.showOnCompany ?? false,
        showOnLocation: existing.showOnLocation ?? true,
        showToAllLocations: existing.showToAllLocations ?? false,
        locations: baseLocationIds,
        openMode: existing.openMode || 'embedded_page',
        userRole: existing.userRole || 'all',
      }),
    })

    if (!updateResponse.ok) {
      const errText = await updateResponse.text()
      console.error('Failed to update menu:', errText)
      return new Response(JSON.stringify({ error: 'Failed to update menu link', details: errText }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Also clean up duplicate Backstage menus if any
    let duplicatesRemoved = 0
    if (backstageMenus.length > 1) {
      for (const dup of backstageMenus) {
        if (dup.id !== existing.id) {
          const delRes = await fetch(`https://services.leadconnectorhq.com/custom-menus/${dup.id}`, {
            method: 'DELETE',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Version': '2021-07-28',
            },
          })
          if (delRes.ok) {
            duplicatesRemoved++
            console.log(`Deleted duplicate Backstage menu: ${dup.id}`)
          }
        }
      }
    }

    return new Response(JSON.stringify({
      success: true,
      before: currentLocations.length,
      after: baseLocationIds.length,
      removed: removedLocations.length,
      duplicatesRemoved,
      baseLocations: baseLocationIds,
      removedLocations,
    }), {
      status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (error) {
    console.error('Cleanup error:', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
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
