import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fullPermissions } from '../_shared/ghl-permissions.ts'
import { getTemplateUserBundle } from '../_shared/ghl-template-permissions.ts'
import { buildUserPayload, hardenUser } from '../_shared/ghl-user-payload.ts'
import { findUserOverride } from '../_shared/user-overrides.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Generate a GHL-compliant password
function generateSecurePassword(): string {
  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const lower = 'abcdefghijklmnopqrstuvwxyz'
  const digits = '0123456789'
  const special = '!@#$%&*'
  const all = upper + lower + digits + special
  let password = upper[Math.floor(Math.random() * upper.length)] +
                 lower[Math.floor(Math.random() * lower.length)] +
                 digits[Math.floor(Math.random() * digits.length)] +
                 special[Math.floor(Math.random() * special.length)]
  for (let i = 4; i < 14; i++) password += all[Math.floor(Math.random() * all.length)]
  return password.split('').sort(() => Math.random() - 0.5).join('')
}

function isGhlPasswordValid(password: string): boolean {
  return password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)
}

interface CreateUserRequest {
  firstName: string
  lastName: string
  email: string
  phone?: string
  password: string
  type: 'account' | 'agency' | 'location'
  role: string
  locationIds?: string[]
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

    // Get request body
    const body: CreateUserRequest = await req.json()
    
    if (!body.firstName || !body.lastName || !body.email || !body.password) {
      return new Response(
        JSON.stringify({ error: 'First name, last name, email and password are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (body.type === 'location' && (!body.locationIds || body.locationIds.length === 0)) {
      return new Response(
        JSON.stringify({ error: 'Location ID is required for location-level users' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // If requesting agency type, verify the authenticated user is an owner
    if (body.type === 'agency') {
      const userId = claimsData.claims.sub as string
      const { data: ownerCheck } = await createClient(supabaseUrl, supabaseServiceKey)
        .from('user_roles')
        .select('role')
        .eq('user_id', userId)
        .eq('role', 'owner')
        .maybeSingle()

      if (!ownerCheck) {
        return new Response(
          JSON.stringify({ error: 'Solo el owner puede crear usuarios de tipo agency' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    }

    // Get OAuth tokens from database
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

    // Build request body for GHL API
    const override = findUserOverride(body.email)

    // Get the FULL template bundle (permissions + scopes + scopesAssignedToOnly)
    const templateBundle = await getTemplateUserBundle(accessToken)
    const templatePermissions = templateBundle.permissions

    const userPayload: Record<string, any> = buildUserPayload({
      companyId: tokenData.company_id,
      bundle: {
        permissions: templatePermissions,
        scopes: templateBundle.scopes,
        scopesAssignedToOnly: templateBundle.scopesAssignedToOnly,
        restrictSubAccount: override?.restrictSubAccount ?? false,
        locationIds: [],
      },
      type: override?.type ?? (body.type === 'agency' ? 'agency' : 'account'),
      role: override?.role ?? (body.role || 'admin'),
      firstName: body.firstName,
      lastName: body.lastName,
      email: body.email,
      password: isGhlPasswordValid(body.password) ? body.password : generateSecurePassword(),
    })

    if (override) {
      userPayload.permissions = { ...userPayload.permissions, ...override.extraPermissions }
      console.log(`[OVERRIDE] Applying override for ${body.email}`)
    }

    if (body.phone) {
      userPayload.phone = body.phone
    }

    // GHL API requires locationIds for all user types
    if (body.type === 'location' && body.locationIds && body.locationIds.length > 0) {
      userPayload.locationIds = body.locationIds
    } else {
      // For account-level users, fetch all locations and grant access to all
      const locationsResponse = await fetch(
        `https://services.leadconnectorhq.com/locations/search?companyId=${tokenData.company_id}`,
        {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Version': '2021-07-28',
          },
        }
      )

      if (!locationsResponse.ok) {
        const errorText = await locationsResponse.text()
        console.error('Failed to fetch locations:', errorText)
        return new Response(
          JSON.stringify({ error: 'Failed to fetch locations for user creation' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const locationsData = await locationsResponse.json()
      const allLocationIds = locationsData.locations?.map((loc: any) => loc.id) || []
      
      if (allLocationIds.length === 0) {
        return new Response(
          JSON.stringify({ error: 'No locations found. Create at least one subaccount first.' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      userPayload.locationIds = allLocationIds
      console.log('Using all locations for agency user:', allLocationIds)
    }

    console.log('Creating user with payload:', { ...userPayload, password: '[REDACTED]' })

    // Create user in GHL
    const ghlResponse = await fetch('https://services.leadconnectorhq.com/users/', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
      },
      body: JSON.stringify(userPayload),
    })

    if (!ghlResponse.ok) {
      const errorText = await ghlResponse.text()
      console.error('Failed to create user in GHL:', errorText)
      
      let userMessage = 'Failed to create user'
      try {
        const errorData = JSON.parse(errorText)
        if (errorData.message) {
          userMessage = errorData.message
        }
      } catch {
        // Keep default message if parsing fails
      }
      
      return new Response(
        JSON.stringify({ error: userMessage, details: errorText }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const ghlData = await ghlResponse.json()
    console.log('User created in GHL:', ghlData)

    // Hardening PUT to make sure scopes (especially users/team-management.*) persist.
    const newGhlUserId = ghlData?.id || ghlData?.userId
    let hardenStatus: number | null = null
    if (newGhlUserId) {
      try {
        await new Promise(r => setTimeout(r, 2000))
        const hardenPayload = buildUserPayload({
          companyId: tokenData.company_id,
          bundle: {
            permissions: userPayload.permissions,
            scopes: templateBundle.scopes,
            scopesAssignedToOnly: templateBundle.scopesAssignedToOnly,
            locationIds: userPayload.locationIds || [],
            restrictSubAccount: override?.restrictSubAccount ?? false,
          },
          type: userPayload.type,
          role: userPayload.role,
        })
        const harden = await hardenUser({ userId: newGhlUserId, accessToken, payload: hardenPayload })
        hardenStatus = harden.status
        console.log(`[PERMS] create-ghl-user hardening PUT status=${harden.status}`)
      } catch (e) {
        console.error('[PERMS] create-ghl-user hardening failed:', e)
      }
    }

    return new Response(
      JSON.stringify({ success: true, user: ghlData, hardenStatus }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Create user error:', error)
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
