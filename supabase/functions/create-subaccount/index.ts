import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fullPermissions } from '../_shared/ghl-permissions.ts'
import { getTemplateUserBundle } from '../_shared/ghl-template-permissions.ts'
import { findUserOverride, applyOverrideToPayload } from '../_shared/user-overrides.ts'
import { enableSaasMode } from '../_shared/ghl-saas.ts'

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

// Generate a GHL-compliant password
function generateSecurePassword(): string {
  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const lower = 'abcdefghijklmnopqrstuvwxyz'
  const digits = '0123456789'
  const special = '!@#$%&*'
  const all = upper + lower + digits + special
  
  let password = ''
  password += upper[Math.floor(Math.random() * upper.length)]
  password += lower[Math.floor(Math.random() * lower.length)]
  password += digits[Math.floor(Math.random() * digits.length)]
  password += special[Math.floor(Math.random() * special.length)]
  
  for (let i = 4; i < 12; i++) {
    password += all[Math.floor(Math.random() * all.length)]
  }
  
  return password.split('').sort(() => Math.random() - 0.5).join('')
}

// Validate password meets GHL requirements
function isPasswordValid(password: string): boolean {
  return password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)
}

interface CreateSubaccountRequest {
  businessName: string
  email: string
  phone?: string
  address?: string
  city?: string
  state?: string
  country?: string
  timezone?: string
  snapshotId?: string
  // End user fields (for resellers creating client subaccounts)
  endUserFirstName?: string
  endUserLastName?: string
  endUserEmail?: string
  endUserPassword?: string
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

    // Get request body
    const body: CreateSubaccountRequest = await req.json()
    
    if (!body.businessName || !body.email) {
      return new Response(
        JSON.stringify({ error: 'Business name and email are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    // Check if user is a reseller
    const { data: roleData } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', userId)
      .eq('role', 'reseller')
      .maybeSingle()

    const isReseller = !!roleData

    // Get user profile for reseller GHL user ID
    const { data: profileData } = await supabaseAdmin
      .from('profiles')
      .select('first_name, last_name, ghl_user_id, email')
      .eq('user_id', userId)
      .single()

    // Get OAuth tokens from database
    console.log('[STEP] Loading OAuth tokens')
    const { data: tokenData, error: tokenError } = await supabaseAdmin
      .from('ghl_oauth_tokens')
      .select('*')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (tokenError) {
      console.error('[ERROR] Token query failed:', tokenError)
      return new Response(
        JSON.stringify({ error: `Token query failed: ${tokenError.message}` }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    if (!tokenData) {
      console.error('[ERROR] No OAuth tokens found in DB')
      return new Response(
        JSON.stringify({ error: 'OAuth connection not established. Please contact the administrator.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }
    console.log('[STEP] Token loaded, company_id:', tokenData.company_id)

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

    // Create subaccount in GHL
    const ghlResponse = await fetch('https://services.leadconnectorhq.com/locations/', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
      },
      body: JSON.stringify({
        companyId: tokenData.company_id,
        name: body.businessName,
        email: body.email,
        phone: body.phone || '',
        address: body.address || '',
        city: body.city || '',
        state: body.state || '',
        country: body.country || 'US',
        timezone: body.timezone || 'America/New_York',
        ...(body.snapshotId ? { snapshotId: body.snapshotId } : {}),
      }),
    })

    if (!ghlResponse.ok) {
      const errorText = await ghlResponse.text()
      console.error('Failed to create subaccount in GHL:', errorText)
      
      let userMessage = 'Failed to create subaccount'
      try {
        const errorData = JSON.parse(errorText)
        if (errorData.message?.includes('locations are allowed')) {
          userMessage = 'Límite de locations alcanzado. Tu cuenta de agencia sandbox solo permite 2 locations.'
        } else if (errorData.message) {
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

    const ghlData = await ghlResponse.json()
    const locationId = ghlData.location?.id || ghlData.id
    console.log('Subaccount created in GHL:', locationId)

    // Activar refacturación (SaaS Mode) heredando configuración de agencia.
    // No-bloqueante: si falla, la subcuenta queda creada y se podrá reparar después.
    const saasResult = await enableSaasMode(accessToken, tokenData.company_id, locationId, {
      source: 'create-subaccount',
      triggeredBy: userId,
    })
    const saasEnabled = saasResult.success

    let endUserGhlId = null
    let endUserEmail = null

    // Get dynamic template bundle (permissions + scopes + scopesAssignedToOnly)
    // GHL accounts with Granular Team Roles ignore `permissions` and only respect scopes.
    const templateBundle = await getTemplateUserBundle(accessToken)
    const templatePerms = templateBundle.permissions

    // Step 1: If reseller, create end user in GHL using subaccount email and auto-generated password
    if (isReseller && body.endUserFirstName) {
      endUserEmail = body.endUserEmail || body.email
      console.log('Creating end user in GHL for reseller subaccount:', endUserEmail)

      // Wait for GHL to provision the location before creating the user
      console.log('Waiting 3 seconds for GHL to provision location before creating user...')
      await new Promise(resolve => setTimeout(resolve, 3000))

      const buildCreatePayload = () => ({
        companyId: tokenData.company_id,
        firstName: sanitizeName(body.endUserFirstName, 'Usuario'),
        lastName: sanitizeName(body.endUserLastName, body.businessName || 'Cliente'),
        email: endUserEmail,
        password: generateSecurePassword(),
        type: 'account',
        role: 'admin',
        locationIds: [locationId],
        permissions: templatePerms,
        ...(templateBundle.scopes.length > 0 ? { scopes: templateBundle.scopes } : {}),
        ...(templateBundle.scopesAssignedToOnly.length > 0
          ? { scopesAssignedToOnly: templateBundle.scopesAssignedToOnly }
          : {}),
      })

      const endUserResponse = await fetch('https://services.leadconnectorhq.com/users/', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'Version': '2021-07-28',
        },
        body: JSON.stringify(buildCreatePayload()),
      })

      if (endUserResponse.ok) {
        const endUserData = await endUserResponse.json()
        endUserGhlId = endUserData.id
        console.log('End user created in GHL:', endUserGhlId)
      } else {
        const errorText = await endUserResponse.text()
        console.error('Failed to create end user (attempt 1):', errorText)
        
        // Retry after additional delay
        console.log('Retrying end user creation after 5 second delay...')
        await new Promise(resolve => setTimeout(resolve, 5000))
        
        const retryResponse = await fetch('https://services.leadconnectorhq.com/users/', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Version': '2021-07-28',
          },
          body: JSON.stringify(buildCreatePayload()),
        })
        
        if (retryResponse.ok) {
          const retryData = await retryResponse.json()
          endUserGhlId = retryData.id
          console.log('End user created on retry:', endUserGhlId)
        } else {
          const retryError = await retryResponse.text()
          console.error('Failed to create end user (attempt 2):', retryError)
        }
      }

      // CRITICAL: GHL frequently ignores `permissions` on initial POST, AND
      // accounts with Granular Team Roles enabled require `scopes` +
      // `scopesAssignedToOnly` (the boolean map is silently ignored).
      // We force a PUT update with the full template bundle. If GHL rejects
      // the scopes payload (422), we retry with permissions-only.
      if (endUserGhlId) {
        console.log('[PERMS] Forcing full bundle sync (perms + scopes) for end user via PUT...')
        await new Promise((r) => setTimeout(r, 2000))

        const fullPayload: Record<string, any> = {
          companyId: tokenData.company_id,
          type: 'account',
          role: 'admin',
          locationIds: [locationId],
          permissions: templatePerms,
          ...(templateBundle.scopes.length > 0 ? { scopes: templateBundle.scopes } : {}),
          ...(templateBundle.scopesAssignedToOnly.length > 0
            ? { scopesAssignedToOnly: templateBundle.scopesAssignedToOnly }
            : {}),
        }
        const permsOnlyPayload: Record<string, any> = {
          companyId: tokenData.company_id,
          type: 'account',
          role: 'admin',
          locationIds: [locationId],
          permissions: templatePerms,
        }

        let synced = false
        for (let attempt = 1; attempt <= 3 && !synced; attempt++) {
          try {
            const enforceResp = await fetch(
              `https://services.leadconnectorhq.com/users/${endUserGhlId}`,
              {
                method: 'PUT',
                headers: {
                  'Authorization': `Bearer ${accessToken}`,
                  'Content-Type': 'application/json',
                  'Version': '2021-07-28',
                },
                body: JSON.stringify(fullPayload),
              },
            )

            if (enforceResp.ok) {
              console.log(
                `[PERMS] ✓ Full bundle enforced on end user (attempt ${attempt}): ` +
                `${Object.keys(templatePerms).length} perms, ` +
                `${templateBundle.scopes.length} scopes, ` +
                `${templateBundle.scopesAssignedToOnly.length} scopesAssignedToOnly`,
              )
              synced = true
              break
            }

            const errText = await enforceResp.text()
            console.error(`[PERMS] Full-bundle attempt ${attempt} failed (${enforceResp.status}):`, errText)

            // If GHL rejects scopes (422 / validation), fall back to perms-only
            if (enforceResp.status === 422 || enforceResp.status === 400) {
              console.log('[PERMS] Falling back to permissions-only PUT...')
              const fallbackResp = await fetch(
                `https://services.leadconnectorhq.com/users/${endUserGhlId}`,
                {
                  method: 'PUT',
                  headers: {
                    'Authorization': `Bearer ${accessToken}`,
                    'Content-Type': 'application/json',
                    'Version': '2021-07-28',
                  },
                  body: JSON.stringify(permsOnlyPayload),
                },
              )
              if (fallbackResp.ok) {
                console.log(`[PERMS] ✓ Permissions-only fallback succeeded (attempt ${attempt})`)
                synced = true
                break
              }
              console.error('[PERMS] Fallback also failed:', await fallbackResp.text())
            }

            if (attempt < 3) await new Promise((r) => setTimeout(r, 3000))
          } catch (err) {
            console.error(`[PERMS] Attempt ${attempt} threw:`, err)
            if (attempt < 3) await new Promise((r) => setTimeout(r, 3000))
          }
        }

        if (!synced) {
          console.error('[PERMS] ⚠ Could not enforce full template bundle after 3 attempts')
        }
      }
    }

    // Step 2: ALWAYS update reseller's GHL user to include new location (separated from client creation)
    if (isReseller && profileData?.ghl_user_id) {
      console.log('Updating reseller GHL user access for location:', locationId)
      
      // Get current locations for reseller
      const getUserResponse = await fetch(`https://services.leadconnectorhq.com/users/${profileData.ghl_user_id}`, {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Version': '2021-07-28',
        },
      })

      if (getUserResponse.ok) {
        const userData = await getUserResponse.json()
        const currentLocationIds = (userData.roles?.locationIds || []) as string[]
        console.log('Reseller current locationIds:', currentLocationIds)
        
        // Check if location is already assigned
        if (!currentLocationIds.includes(locationId)) {
          // Check for user-specific overrides
          const resellerEmail = profileData?.email || ''
          const override = findUserOverride(resellerEmail)
          
          let updatePayload: Record<string, any> = {
            companyId: tokenData.company_id,
            type: 'account',
            role: 'admin',
            locationIds: [...currentLocationIds, locationId],
            permissions: templatePerms,
          }

          if (override) {
            console.log(`[OVERRIDE] Applying override for ${resellerEmail}: type=${override.type}, role=${override.role}`)
            const overridden = applyOverrideToPayload(override, updatePayload)
            updatePayload = { ...updatePayload, ...overridden }
          }

          const updateResellerResponse = await fetch(`https://services.leadconnectorhq.com/users/${profileData.ghl_user_id}`, {
            method: 'PUT',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
              'Version': '2021-07-28',
            },
            body: JSON.stringify(updatePayload),
          })
          
          if (updateResellerResponse.ok) {
            console.log('Successfully updated reseller GHL user with new location:', locationId)
          } else {
            const errorText = await updateResellerResponse.text()
            console.error('Failed to update reseller GHL user:', errorText)
          }
        } else {
          console.log('Location already assigned to reseller, skipping update')
        }
      } else {
        const errorText = await getUserResponse.text()
        console.error('Failed to get reseller GHL user data:', errorText)
      }
    }

    // Store subaccount in our database
    const { data: subaccount, error: insertError } = await supabaseAdmin
      .from('ghl_subaccounts')
      .insert({
        user_id: userId,
        ghl_location_id: locationId,
        business_name: body.businessName,
        email: body.email,
        phone: body.phone,
        address: body.address,
        city: body.city,
        state: body.state,
        country: body.country || 'US',
        timezone: body.timezone || 'America/New_York',
        status: 'active',
        end_user_email: endUserEmail,
        end_user_ghl_id: endUserGhlId,
        saas_enabled: saasEnabled,
      })
      .select()
      .single()

    if (insertError) {
      console.error('Failed to store subaccount:', insertError)
      return new Response(
        JSON.stringify({ error: 'Subaccount created but failed to store locally' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Create notification for owners if reseller created subaccount
    if (isReseller) {
      await supabaseAdmin
        .from('owner_notifications')
        .insert({
          type: 'subaccount_created',
          title: 'Nueva subcuenta creada',
          message: `${profileData?.first_name || 'Revendedor'} ${profileData?.last_name || ''} creó la subcuenta "${body.businessName}"`,
          metadata: {
            reseller_id: userId,
            location_id: locationId,
            end_user_email: endUserEmail,
          },
        })
    }

    return new Response(
      JSON.stringify({ success: true, subaccount }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )

  } catch (error) {
    console.error('[FATAL] Create subaccount error:', error)
    const message = error instanceof Error ? error.message : String(error)
    return new Response(
      JSON.stringify({ error: `Internal error: ${message}` }),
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
