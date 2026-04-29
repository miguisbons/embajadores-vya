import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fullPermissions } from '../_shared/ghl-permissions.ts'
import { getTemplateUserPermissions } from '../_shared/ghl-template-permissions.ts'
import { findUserOverride, applyOverrideToPayload } from '../_shared/user-overrides.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface UpdateUserRequest {
  userId: string // GHL user ID
  type?: 'account' | 'agency' // Default: 'account'. Only owner should use 'agency'
  locationIds?: string[] // Specific location IDs to assign
  clearLocations?: boolean // If true, remove all location assignments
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

    const { data: { user } } = await supabaseUser.auth.getUser()
    if (!user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get request body
    const body: UpdateUserRequest = await req.json()
    
    if (!body.userId) {
      return new Response(
        JSON.stringify({ error: 'userId is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get OAuth tokens from database
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)
    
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
      const refreshResponse = await refreshAccessToken(tokenData.refresh_token)
      if (!refreshResponse.success) {
        return new Response(
          JSON.stringify({ error: 'Failed to refresh access token' }),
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

    // If requesting agency type, verify the authenticated user is an owner
    const userType = body.type || 'account'
    if (userType === 'agency') {
      const { data: ownerCheck } = await supabaseAdmin
        .from('user_roles')
        .select('role')
        .eq('user_id', user.id)
        .eq('role', 'owner')
        .maybeSingle()

      if (!ownerCheck) {
        return new Response(
          JSON.stringify({ error: 'Solo el owner puede asignar tipo agency' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    }
    let locationIds: string[] = []
    
    if (body.clearLocations) {
      locationIds = []
    } else if (body.locationIds && body.locationIds.length > 0) {
      // Use explicitly provided locationIds
      locationIds = body.locationIds
    }
    // If no locationIds provided and not clearing, locationIds stays empty

    console.log('LocationIds to assign:', body.clearLocations ? 'CLEARING ALL' : locationIds.length, 'type:', userType)

    // Look up the user's email to check for overrides
    const searchRes = await fetch(`https://services.leadconnectorhq.com/users/${body.userId}`, {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Version': '2021-07-28',
      },
    })
    let userEmail = ''
    if (searchRes.ok) {
      const searchData = await searchRes.json()
      userEmail = searchData.email || ''
    }

    const override = findUserOverride(userEmail)

    // Get dynamic permissions from template user
    const templatePermissions = await getTemplateUserPermissions(accessToken)

    // Update user in GHL with template permissions
    let updatePayload: Record<string, any> = {
      companyId: tokenData.company_id,
      type: userType,
      role: 'admin',
      permissions: templatePermissions,
      locationIds: locationIds,
    }

    if (override) {
      console.log(`[OVERRIDE] Applying override for ${userEmail}: type=${override.type}, role=${override.role}`)
      const overridden = applyOverrideToPayload(override, updatePayload)
      updatePayload = { ...updatePayload, ...overridden }
    }

    console.log('Updating user with payload:', JSON.stringify({ companyId: tokenData.company_id, type: updatePayload.type, userId: body.userId, locationCount: locationIds.length, hasOverride: !!override }))

    const ghlResponse = await fetch(`https://services.leadconnectorhq.com/users/${body.userId}`, {
      method: 'PUT',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
      },
      body: JSON.stringify(updatePayload),
    })

    if (!ghlResponse.ok) {
      const errorText = await ghlResponse.text()
      console.error('Failed to update user:', errorText)
      return new Response(
        JSON.stringify({ error: 'Failed to update user', details: errorText }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const ghlData = await ghlResponse.json()
    console.log('User updated successfully:', ghlData)

    return new Response(
      JSON.stringify({ success: true, user: ghlData }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Update user error:', error)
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
