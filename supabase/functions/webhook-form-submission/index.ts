import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fullPermissions } from '../_shared/ghl-permissions.ts'
import { getTemplateUserPermissions } from '../_shared/ghl-template-permissions.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Sanitize name to meet GHL requirements: must start with a letter and contain only letters, numbers, accents and spaces
function sanitizeName(name: string | undefined, fallback: string): string {
  if (!name || name.trim() === '') {
    return fallback
  }
  
  // Remove leading/trailing whitespace
  let sanitized = name.trim()
  
  // If it doesn't start with a letter, prepend the fallback or a default
  if (!/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]/.test(sanitized)) {
    sanitized = fallback
  }
  
  // Remove any characters that aren't letters, numbers, accents, or spaces
  sanitized = sanitized.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑüÜ\s]/g, '').trim()
  
  // If still empty or invalid, use fallback
  if (!sanitized || !/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]/.test(sanitized)) {
    return fallback
  }
  
  return sanitized
}

// Interface for GHL form webhook payload
interface FormSubmissionPayload {
  // Standard GHL form fields
  first_name?: string
  firstName?: string
  last_name?: string
  lastName?: string
  email?: string
  phone?: string
  // Business fields
  business_name?: string
  businessName?: string
  company_name?: string
  companyName?: string
  nombre_de_tu_negocio?: string
  // Address fields
  address?: string
  direccion?: string
  city?: string
  ciudad?: string
  state?: string
  estado?: string
  country?: string
  pais?: string
  postal_code?: string
  postalCode?: string
  codigo_postal?: string
  // Any other fields from GHL
  [key: string]: any
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  console.log('Webhook received:', req.method)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    // Parse the incoming payload
    let body: FormSubmissionPayload
    const contentType = req.headers.get('content-type') || ''
    
    if (contentType.includes('application/json')) {
      body = await req.json()
    } else if (contentType.includes('application/x-www-form-urlencoded')) {
      const formData = await req.formData()
      body = Object.fromEntries(formData.entries()) as FormSubmissionPayload
    } else {
      // Try to parse as JSON anyway
      const text = await req.text()
      try {
        body = JSON.parse(text)
      } catch {
        // Try URL-encoded
        const params = new URLSearchParams(text)
        body = Object.fromEntries(params.entries()) as FormSubmissionPayload
      }
    }

    console.log('Parsed webhook payload:', JSON.stringify(body, null, 2))

    // Extract fields with fallbacks for different naming conventions
    const firstName = body.first_name || body.firstName || body.nombre || ''
    const lastName = body.last_name || body.lastName || body.apellido || ''
    const email = body.email || ''
    const phone = body.phone || body.telefono || ''
    const businessName = body.business_name || body.businessName || body.company_name || 
                        body.companyName || body.nombre_de_tu_negocio || 
                        body.nombre_negocio || `${firstName} ${lastName}`.trim() || 'Nueva Subcuenta'
    const address = body.address || body.direccion || ''
    const city = body.city || body.ciudad || ''
    const state = body.state || body.estado || ''
    const country = body.country || body.pais || 'CO'
    const postalCode = body.postal_code || body.postalCode || body.codigo_postal || ''

    // Validate required fields
    if (!email) {
      console.error('Missing required field: email')
      return new Response(
        JSON.stringify({ error: 'Email is required', received: body }),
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
      console.error('No OAuth tokens found:', tokenError)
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

    // Get owner user ID for storing the subaccount
    const { data: ownerRole } = await supabaseAdmin
      .from('user_roles')
      .select('user_id')
      .eq('role', 'owner')
      .limit(1)
      .single()

    const ownerId = ownerRole?.user_id || tokenData.user_id

    // Step 1: Create subaccount in GHL
    console.log('Creating subaccount in GHL...')
    const ghlLocationResponse = await fetch('https://services.leadconnectorhq.com/locations/', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
      },
      body: JSON.stringify({
        companyId: tokenData.company_id,
        name: businessName,
        email: email,
        phone: phone,
        address: address,
        city: city,
        state: state,
        country: country,
        postalCode: postalCode,
        timezone: 'America/Bogota',
      }),
    })

    if (!ghlLocationResponse.ok) {
      const errorText = await ghlLocationResponse.text()
      console.error('Failed to create subaccount in GHL:', errorText)
      return new Response(
        JSON.stringify({ error: 'Failed to create subaccount', details: errorText }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const locationData = await ghlLocationResponse.json()
    const locationId = locationData.location?.id || locationData.id
    console.log('Subaccount created with ID:', locationId)

    // Store subaccount in our database
    await supabaseAdmin
      .from('ghl_subaccounts')
      .insert({
        user_id: ownerId,
        ghl_location_id: locationId,
        business_name: businessName,
        email: email,
        phone: phone,
        address: address,
        city: city,
        state: state,
        country: country,
        timezone: 'America/Bogota',
        status: 'active',
      })

    // Step 2: Wait a moment for GHL to provision the location, then create user
    console.log('Waiting for GHL to provision location before creating user...')
    await new Promise(resolve => setTimeout(resolve, 3000))
    console.log('Creating user in GHL...')
    
    // Generate a secure password
    const password = generateSecurePassword()

    // Permissions and scopes imported from shared module

    const sanitizedFirstName = sanitizeName(firstName, 'Usuario')
    const sanitizedLastName = sanitizeName(lastName, businessName || 'Cliente')

    // Get dynamic permissions from template user
    const templatePerms = await getTemplateUserPermissions(accessToken)

    const userPayload = {
      companyId: tokenData.company_id,
      firstName: sanitizedFirstName,
      lastName: sanitizedLastName,
      email: email,
      password: password,
      type: 'account',
      role: 'admin',
      permissions: templatePerms,
      locationIds: [locationId],
    }

    console.log('Creating user with payload:', { ...userPayload, password: '[REDACTED]' })

    const ghlUserResponse = await fetch('https://services.leadconnectorhq.com/users/', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
      },
      body: JSON.stringify(userPayload),
    })

    let userData = null
    if (!ghlUserResponse.ok) {
      const errorText = await ghlUserResponse.text()
      console.error('Failed to create user in GHL (attempt 1):', errorText)
      
      // Retry once after additional delay
      console.log('Retrying user creation after 5 second delay...')
      await new Promise(resolve => setTimeout(resolve, 5000))
      
      const retryResponse = await fetch('https://services.leadconnectorhq.com/users/', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'Version': '2021-07-28',
        },
        body: JSON.stringify(userPayload),
      })
      
      if (!retryResponse.ok) {
        const retryError = await retryResponse.text()
        console.error('Failed to create user in GHL (attempt 2):', retryError)
      } else {
        userData = await retryResponse.json()
        console.log('User created on retry:', userData)
      }
    } else {
      userData = await ghlUserResponse.json()
      console.log('User created:', userData)
    }

    // Store end user info in the subaccount record
    if (userData) {
      const ghlUserId = userData.id || userData.userId
      await supabaseAdmin
        .from('ghl_subaccounts')
        .update({
          end_user_email: email,
          end_user_ghl_id: ghlUserId,
        })
        .eq('ghl_location_id', locationId)
    }

    return new Response(
      JSON.stringify({ 
        success: true, 
        message: 'Subaccount and user created successfully',
        locationId: locationId,
        userCreated: userData !== null,
        email: email,
        businessName: businessName,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('Webhook error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error', details: String(error) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

function generateSecurePassword(): string {
  const uppercase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const lowercase = 'abcdefghijklmnopqrstuvwxyz'
  const numbers = '0123456789'
  const special = '!@#$%^&*'
  const allChars = uppercase + lowercase + numbers + special

  // Ensure at least one of each required type
  let password = ''
  password += uppercase.charAt(Math.floor(Math.random() * uppercase.length))
  password += lowercase.charAt(Math.floor(Math.random() * lowercase.length))
  password += numbers.charAt(Math.floor(Math.random() * numbers.length))
  password += special.charAt(Math.floor(Math.random() * special.length))

  // Fill remaining with random characters (12 more for 16 total)
  for (let i = 0; i < 12; i++) {
    password += allChars.charAt(Math.floor(Math.random() * allChars.length))
  }

  // Shuffle the password to randomize position of required characters
  return password.split('').sort(() => Math.random() - 0.5).join('')
}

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
