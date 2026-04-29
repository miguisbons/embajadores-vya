import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fullPermissions } from '../_shared/ghl-permissions.ts'
import { getTemplateUserBundle } from '../_shared/ghl-template-permissions.ts'
import { buildUserPayload, hardenUser } from '../_shared/ghl-user-payload.ts'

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

// Validate password meets GHL requirements
function isGhlPasswordValid(password: string): boolean {
  return password.length >= 8 &&
    /[A-Z]/.test(password) &&
    /[a-z]/.test(password) &&
    /[0-9]/.test(password) &&
    /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)
}

interface CreateResellerRequest {
  firstName: string
  lastName: string
  email: string
  phone?: string
  password: string
  businessName?: string
  // New fields for existing mode
  mode?: 'new' | 'existing'
  ghlUserId?: string
  ghlLocationIds?: string[]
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
    const { data: claimsData, error: claimsError } = await supabaseUser.auth.getClaims(token)
    
    if (claimsError || !claimsData?.claims) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const requestingUserId = claimsData.claims.sub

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
        JSON.stringify({ error: 'Solo el owner puede crear revendedores' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Get request body
    const body: CreateResellerRequest = await req.json()
    const mode = body.mode || 'new'

    // Validate required fields based on mode
    if (mode === 'new') {
      if (!body.firstName || !body.lastName || !body.email || !body.password || !body.businessName) {
        return new Response(
          JSON.stringify({ error: 'Nombre, apellido, email, contraseña y nombre del negocio son requeridos' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    } else {
      // existing mode
      if (!body.firstName || !body.lastName || !body.email || !body.password || !body.ghlUserId || !body.ghlLocationIds?.length) {
        return new Response(
          JSON.stringify({ error: 'Nombre, apellido, email, contraseña, usuario GHL y ubicaciones son requeridos' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }
    }

    // Get OAuth tokens
    const { data: tokenData, error: tokenError } = await supabaseAdmin
      .from('ghl_oauth_tokens')
      .select('*')
      .limit(1)
      .single()

    if (tokenError || !tokenData) {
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

      await supabaseAdmin
        .from('ghl_oauth_tokens')
        .update({
          access_token: refreshResponse.access_token,
          refresh_token: refreshResponse.refresh_token,
          expires_at: new Date(Date.now() + (refreshResponse.expires_in * 1000)).toISOString(),
        })
        .eq('id', tokenData.id)
    }

    // Step 1: Create auth user in Supabase
    const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
      email: body.email,
      password: body.password,
      email_confirm: true,
      user_metadata: {
        first_name: body.firstName,
        last_name: body.lastName,
      },
    })

    if (authError) {
      console.error('Error creating auth user:', authError)
      return new Response(
        JSON.stringify({ error: authError.message }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const newUserId = authData.user.id
    console.log(`Created auth user: ${body.email} with ID ${newUserId}`)

    // Step 2: Update profile with phone if provided
    if (body.phone) {
      await supabaseAdmin
        .from('profiles')
        .update({ phone: body.phone })
        .eq('user_id', newUserId)
    }

    // Step 3: Assign 'reseller' role
    const { error: roleInsertError } = await supabaseAdmin
      .from('user_roles')
      .insert({
        user_id: newUserId,
        role: 'reseller',
      })

    if (roleInsertError) {
      console.error('Error assigning reseller role:', roleInsertError)
    }

    // Handle based on mode
    if (mode === 'existing') {
      // EXISTING MODE: Link existing GHL user and import their subaccounts
      const ghlUserId = body.ghlUserId!
      const locationIds = body.ghlLocationIds!

      console.log(`Linking existing GHL user ${ghlUserId} with ${locationIds.length} locations`)

      // Save ghl_user_id to profile and store original location IDs
      await supabaseAdmin
        .from('profiles')
        .update({ 
          ghl_user_id: ghlUserId,
          original_location_ids: locationIds,
        })
        .eq('user_id', newUserId)

      // Import existing subaccounts from GHL
      const importedLocations: string[] = []
      
      for (const locationId of locationIds) {
        try {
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

            // Upsert subaccount (in case it already exists in DB)
            const { error: upsertError } = await supabaseAdmin
              .from('ghl_subaccounts')
              .upsert({
                user_id: newUserId,
                ghl_location_id: locationId,
                business_name: loc.name || 'Sin nombre',
                email: loc.email || body.email,
                phone: loc.phone || body.phone || null,
                address: loc.address || null,
                city: loc.city || null,
                state: loc.state || null,
                country: loc.country || 'US',
                timezone: loc.timezone || 'America/New_York',
                status: 'active',
              }, { 
                onConflict: 'ghl_location_id',
                ignoreDuplicates: false,
              })

            if (upsertError) {
              console.error(`Error upserting location ${locationId}:`, upsertError)
            } else {
              importedLocations.push(loc.name || locationId)
            }
          }
        } catch (e) {
          console.error(`Error fetching location ${locationId}:`, e)
        }
      }

      // Create notification for owners
      await supabaseAdmin
        .from('owner_notifications')
        .insert({
          type: 'reseller_created',
          title: 'Revendedor vinculado (usuario existente)',
          message: `${body.firstName} ${body.lastName} (${body.email}) fue vinculado como revendedor con ${importedLocations.length} subcuentas existentes`,
          metadata: {
            reseller_id: newUserId,
            ghl_user_id: ghlUserId,
            location_ids: locationIds,
            imported_locations: importedLocations,
            mode: 'existing',
          },
        })

      // Create custom menu link ONLY for the reseller's base location (oldest one)
      const baseLocationId = locationIds[0]
      await createCustomMenuLink(accessToken, baseLocationId)

      console.log(`Reseller linked successfully: ${body.email} with ${importedLocations.length} subaccounts`)

      // Best-effort: send credentials email and add tag
      const notificationResult = await sendCredentialsAndTag(
        body.email, body.firstName, body.lastName, body.phone, body.password
      )

      return new Response(
        JSON.stringify({ 
          success: true, 
          mode: 'existing',
          notification: notificationResult,
          user: {
            id: newUserId,
            email: body.email,
            firstName: body.firstName,
            lastName: body.lastName,
            ghl_user_id: ghlUserId,
            location_ids: locationIds,
            imported_count: importedLocations.length,
          }
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    } else {
      // NEW MODE: Create new GHL location and user (original flow)
      const companyId = tokenData.company_id

      // Step 4: Create initial subaccount in GHL for the reseller
      const ghlLocationResponse = await fetch('https://services.leadconnectorhq.com/locations/', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'Version': '2021-07-28',
        },
        body: JSON.stringify({
          companyId: companyId,
          name: body.businessName,
          email: body.email,
          phone: body.phone || '',
          country: 'US',
          timezone: 'America/New_York',
        }),
      })

      if (!ghlLocationResponse.ok) {
        const errorText = await ghlLocationResponse.text()
        console.error('Failed to create GHL location:', errorText)
        return new Response(
          JSON.stringify({ error: 'Error al crear la subcuenta inicial en GHL', details: errorText }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        )
      }

      const ghlLocationData = await ghlLocationResponse.json()
      const locationId = ghlLocationData.location?.id || ghlLocationData.id
      console.log(`Created GHL location: ${locationId}`)

      // Wait for GHL to provision the location before creating the user
      console.log('Waiting 3 seconds for GHL to provision location...')
      await new Promise(resolve => setTimeout(resolve, 3000))

      // Step 5: Create GHL user (location-level) with access to the initial location
      // Use the FULL bundle (permissions + scopes + scopesAssignedToOnly) so that
      // GHL accounts with Granular Team Roles enabled get the right toggles.
      const templateBundle = await getTemplateUserBundle(accessToken)
      const templatePerms = templateBundle.permissions
      const ghlUserPayload = buildUserPayload({
        companyId,
        bundle: {
          permissions: templateBundle.permissions,
          scopes: templateBundle.scopes,
          scopesAssignedToOnly: templateBundle.scopesAssignedToOnly,
          locationIds: [locationId],
          restrictSubAccount: false,
        },
        type: 'account',
        role: 'admin',
        firstName: body.firstName,
        lastName: body.lastName,
        email: body.email,
        password: isGhlPasswordValid(body.password) ? body.password : generateSecurePassword(),
      })

      let ghlUserResponse = await fetch('https://services.leadconnectorhq.com/users/', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'Version': '2021-07-28',
        },
        body: JSON.stringify(ghlUserPayload),
      })

      // Retry once if location not yet provisioned
      let ghlUserId = null
      if (!ghlUserResponse.ok) {
        const errorText = await ghlUserResponse.text()
        console.error('Failed to create GHL user (attempt 1):', errorText)
        
        if (errorText.includes('could not find the locations')) {
          console.log('Location not ready, retrying in 5 seconds...')
          await new Promise(resolve => setTimeout(resolve, 5000))
          
          ghlUserResponse = await fetch('https://services.leadconnectorhq.com/users/', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
              'Version': '2021-07-28',
            },
            body: JSON.stringify(ghlUserPayload),
          })
          
          if (!ghlUserResponse.ok) {
            const retryErrorText = await ghlUserResponse.text()
            console.error('Failed to create GHL user (attempt 2):', retryErrorText)
          }
        } else if (errorText.includes('already exists')) {
          // User already exists in GHL — search and link
          console.log('User already exists in GHL, searching to link...')
          const searchRes = await fetch(
            `https://services.leadconnectorhq.com/users/search?companyId=${companyId}&query=${encodeURIComponent(body.email)}&limit=10`,
            {
              headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Version': '2021-07-28',
                'Accept': 'application/json',
              },
            }
          )
          if (searchRes.ok) {
            const searchData = await searchRes.json()
            const existingUser = (searchData.users || []).find((u: any) => u.email?.toLowerCase() === body.email.toLowerCase())
            if (existingUser) {
              ghlUserId = existingUser.id
              console.log(`Found existing GHL user: ${ghlUserId}, linking...`)
              
              // Also add the new location to the existing user
              const existingLocationIds = existingUser.permissions?.locationIds || []
              if (!existingLocationIds.includes(locationId)) {
                await fetch(`https://services.leadconnectorhq.com/users/${ghlUserId}`, {
                  method: 'PUT',
                  headers: {
                    'Authorization': `Bearer ${accessToken}`,
                    'Content-Type': 'application/json',
                    'Version': '2021-07-28',
                  },
                  body: JSON.stringify({
                    companyId,
                    locationIds: [...existingLocationIds, locationId],
                    permissions: templatePerms,
                  }),
                })
                console.log(`Added location ${locationId} to existing user`)
              }
            }
          }
        }
      }

      if (!ghlUserId && ghlUserResponse.ok) {
        const ghlUserData = await ghlUserResponse.json()
        ghlUserId = ghlUserData.id
        console.log(`Created GHL user: ${ghlUserId}`)
      }

      if (ghlUserId) {
        // Step 6: Save ghl_user_id to profiles
        await supabaseAdmin
          .from('profiles')
          .update({ ghl_user_id: ghlUserId })
          .eq('user_id', newUserId)

        // Hardening PUT: GHL frequently ignores scopes on initial POST.
        // Re-apply the unified bundle so Granular Team Roles toggles
        // (including users/team-management.*) are persisted.
        try {
          await new Promise(r => setTimeout(r, 2000))
          const hardenPayload = buildUserPayload({
            companyId,
            bundle: {
              permissions: templateBundle.permissions,
              scopes: templateBundle.scopes,
              scopesAssignedToOnly: templateBundle.scopesAssignedToOnly,
              locationIds: [locationId],
              restrictSubAccount: false,
            },
            type: 'account',
            role: 'admin',
          })
          const harden = await hardenUser({ userId: ghlUserId, accessToken, payload: hardenPayload })
          console.log(`[PERMS] reseller hardening PUT status=${harden.status}`)
        } catch (e) {
          console.error('[PERMS] reseller hardening failed:', e)
        }
      }

      // Step 7: Save initial subaccount to database
      await supabaseAdmin
        .from('ghl_subaccounts')
        .insert({
          user_id: newUserId,
          ghl_location_id: locationId,
          business_name: body.businessName,
          email: body.email,
          phone: body.phone,
          country: 'US',
          timezone: 'America/New_York',
          status: 'active',
        })

      // Create custom menu link for reseller's base location
      await createCustomMenuLink(accessToken, locationId)

      // Step 8: Create notification for owners
      await supabaseAdmin
        .from('owner_notifications')
        .insert({
          type: 'reseller_created',
          title: 'Nuevo revendedor creado',
          message: `${body.firstName} ${body.lastName} (${body.email}) fue agregado como revendedor con el negocio "${body.businessName}"`,
          metadata: {
            reseller_id: newUserId,
            location_id: locationId,
            ghl_user_id: ghlUserId,
            mode: 'new',
          },
        })

      console.log(`Reseller created successfully: ${body.email}`)

      // Best-effort: send credentials email and add tag
      const notificationResult = await sendCredentialsAndTag(
        body.email, body.firstName, body.lastName, body.phone, body.password
      )

      return new Response(
        JSON.stringify({ 
          success: true, 
          mode: 'new',
          notification: notificationResult,
          user: {
            id: newUserId,
            email: body.email,
            firstName: body.firstName,
            lastName: body.lastName,
            ghl_user_id: ghlUserId,
            location_id: locationId,
          }
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

  } catch (error) {
    console.error('Create reseller error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})

async function createCustomMenuLink(accessToken: string, locationId: string) {
  try {
    // 1. Fetch existing custom menu links
    const listResponse = await fetch('https://services.leadconnectorhq.com/custom-menus/', {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
      },
    })

    if (listResponse.ok) {
      const listData = await listResponse.json()
      console.log('Custom menus API response keys:', Object.keys(listData))
      console.log('Custom menus API full response:', JSON.stringify(listData).substring(0, 2000))
      const menus = listData.customMenus || listData.customMenuLinks || listData.links || listData.data || listData.menus || (Array.isArray(listData) ? listData : [])
      const menuArray = Array.isArray(menus) ? menus : []
      console.log('Parsed menu array length:', menuArray.length, 'titles:', menuArray.map((m: any) => m.title))

    // 2. Find existing "Backstage" link — prioritize the one with most locationIds (the main one)
      const backstageMenus = menuArray.filter(
        (m: any) => m.title === 'Backstage' && m.url === 'https://vya.lovable.app'
      )
      const existing = backstageMenus.length > 1
        ? backstageMenus.reduce((best: any, m: any) =>
            (m.locations?.length || 0) > (best.locations?.length || 0) ? m : best
          )
        : backstageMenus[0]

      if (existing) {
        const existingLocations: string[] = existing.locations || []
        if (existingLocations.includes(locationId)) {
          console.log('Custom menu link already includes location:', locationId)
          return
        }

        // 3. Update existing link adding the new location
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
            locations: [...existingLocations, locationId],
            openMode: existing.openMode || 'embedded_page',
            userRole: existing.userRole || 'all',
          }),
        })

        if (!updateResponse.ok) {
          console.error('Failed to update custom menu link:', await updateResponse.text())
        } else {
          console.log('Custom menu link updated, added location:', locationId)
        }
        return
      }
    } else {
      console.error('Failed to list custom menu links:', await listResponse.text())
    }

    // 4. No existing link found — create new one
    console.log('No existing Backstage menu found, creating new one for location:', locationId)
    const response = await fetch('https://services.leadconnectorhq.com/custom-menus/', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
      },
      body: JSON.stringify({
        title: 'Backstage',
        url: 'https://vya.lovable.app',
        icon: { name: 'link', fontFamily: 'fas' },
        showOnCompany: false,
        showOnLocation: true,
        showToAllLocations: false,
        locations: [locationId],
        openMode: 'embedded_page',
        userRole: 'all',
      }),
    })
    if (!response.ok) {
      console.error('Failed to create custom menu link:', await response.text())
    } else {
      console.log('Custom menu link created for location:', locationId)
    }
  } catch (err) {
    console.error('Error creating custom menu link:', err)
  }
}

const NOTIFICATION_LOCATION_ID = 'iEaUdbdlOcZGjDdNGcq1'

async function sendCredentialsAndTag(
  email: string,
  firstName: string,
  lastName: string,
  phone: string | undefined,
  password: string
): Promise<{ emailSent: boolean; tagAdded: boolean; error?: string }> {
  try {
    console.log('Sending credentials notification to:', email)

    const apiKey = Deno.env.get('GHL_NOTIFICATION_API_KEY')
    if (!apiKey) {
      console.error('GHL_NOTIFICATION_API_KEY not configured')
      return { emailSent: false, tagAdded: false, error: 'Notification API key not configured' }
    }

    const locationAccessToken = apiKey

    // 2. Search for existing contact
    const searchRes = await fetch(
      `https://services.leadconnectorhq.com/contacts/?locationId=${NOTIFICATION_LOCATION_ID}&query=${encodeURIComponent(email)}&limit=1`,
      {
        headers: {
          'Authorization': `Bearer ${locationAccessToken}`,
          'Version': '2021-07-28',
          'Accept': 'application/json',
        },
      }
    )

    let contactId: string | null = null

    if (searchRes.ok) {
      const searchData = await searchRes.json()
      const contacts = searchData.contacts || []
      const match = contacts.find((c: any) => c.email?.toLowerCase() === email.toLowerCase())
      if (match) {
        contactId = match.id
        console.log('Found existing contact:', contactId)
      }
    }

    // 3. Create contact if not found
    if (!contactId) {
      const createContactRes = await fetch('https://services.leadconnectorhq.com/contacts/', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${locationAccessToken}`,
          'Content-Type': 'application/json',
          'Version': '2021-07-28',
        },
        body: JSON.stringify({
          locationId: NOTIFICATION_LOCATION_ID,
          firstName,
          lastName,
          email,
          phone: phone || '',
          tags: ['revendedor'],
        }),
      })

      if (!createContactRes.ok) {
        const errText = await createContactRes.text()
        console.error('Failed to create contact:', errText)
        // Handle duplicate contact error - extract contactId from error
        try {
          const errorData = JSON.parse(errText)
          if (errorData.meta?.contactId) {
            contactId = errorData.meta.contactId
            console.log('Using existing contact from duplicate error:', contactId)
          }
        } catch (_) { /* ignore parse error */ }
        if (!contactId) {
          return { emailSent: false, tagAdded: false, error: 'Failed to create contact' }
        }
      } else {
        const contactData = await createContactRes.json()
        contactId = contactData.contact?.id || contactData.id
        console.log('Created contact:', contactId, 'with tag revendedor')
      }
    } else {
      // 4. Add tag to existing contact
      const tagRes = await fetch(`https://services.leadconnectorhq.com/contacts/${contactId}/tags`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${locationAccessToken}`,
          'Content-Type': 'application/json',
          'Version': '2021-07-28',
        },
        body: JSON.stringify({ tags: ['revendedor'] }),
      })

      if (tagRes.ok) {
        console.log('Tag "revendedor" added to contact:', contactId)
      } else {
        console.error('Failed to add tag:', await tagRes.text())
      }
    }

    let tagAdded = true

    // 5. Send email with credentials
    const emailHtml = `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; color: #333;">
  <h1 style="color: #2563eb;">🚀 Bienvenid@ a vackstages</h1>
  <p style="color: #e53e3e; font-weight: bold;">⚠️ Por favor lee este mensaje completo, aquí tienes TODO lo necesario para empezar correctamente.</p>
  <hr style="border: 1px solid #e2e8f0; margin: 20px 0;" />

  <h2 style="color: #2563eb;">🔐 PLATAFORMA vackstages (Panel de control)</h2>
  <p>👉 <a href="https://revendedor.vackstages.com" style="color: #2563eb;">https://revendedor.vackstages.com</a></p>
  <div style="background: #f7fafc; border-radius: 8px; padding: 15px; margin: 10px 0;">
    <p style="margin: 5px 0;">👤 <strong>Usuario:</strong> ${email}</p>
    <p style="margin: 5px 0;">🔑 <strong>Contraseña:</strong> ${password}</p>
  </div>
  <p>Desde aquí podrás:</p>
  <ul>
    <li>✔ Crear cuentas ilimitadas</li>
    <li>✔ Administrar clientes</li>
    <li>✔ Pausar o eliminar cuentas</li>
    <li>✔ Gestionar todo desde un solo lugar</li>
  </ul>
  <p>📹 Dentro encontrarás un video explicativo + guía de instalación</p>
  <hr style="border: 1px solid #e2e8f0; margin: 20px 0;" />

  <h2 style="color: #2563eb;">🔑 PLATAFORMA GOHIGHLEVEL (Software principal)</h2>
  <p>👉 <a href="https://app.gohighlevel.com" style="color: #2563eb;">https://app.gohighlevel.com</a></p>
  <ol>
    <li>Usuario: email de compra</li>
    <li>Contraseña: te llega por correo</li>
    <li>Puede pedir código de verificación</li>
    <li>Agregar método de pago (obligatorio)</li>
  </ol>
  <p>📌 Solo se cobra si usas emails o SMS<br/>📧 Incluye hasta 10.000 emails gratis/mes</p>
  <hr style="border: 1px solid #e2e8f0; margin: 20px 0;" />

  <h2 style="color: #2563eb;">📚 FORMACIÓN (Empieza aquí)</h2>
  <p>🎓 <a href="https://digitaltodoenuno.com/curso-basico" style="color: #2563eb;">Curso Básico</a></p>
  <p>🎓 <a href="https://digitaltodoenuno.com/curso-avanzado" style="color: #2563eb;">Curso Avanzado</a></p>
  <p>🎓 <a href="https://drive.google.com/drive/folders/1aehBGuNwSX2oHJh5GNstltsLG8yLDeuO" style="color: #2563eb;">Facebook Ads</a></p>
  <hr style="border: 1px solid #e2e8f0; margin: 20px 0;" />

  <h2 style="color: #2563eb;">👥 COMUNIDAD vackstages</h2>
  <p>👉 Canal oficial (IMPORTANTE unirte primero):</p>
  <p><a href="https://chat.whatsapp.com/Ch38yGOlvVW5QMCRDaqNpP" style="color: #2563eb;">Unirse al canal</a></p>
  <hr style="border: 1px solid #e2e8f0; margin: 20px 0;" />

  <h2 style="color: #2563eb;">🔥 ACCESO VIP (1 mes GRATIS)</h2>
  <p>Tienes acceso a nuestra comunidad privada durante 1 mes sin costo:</p>
  <p>👉 <a href="https://comunidad.vackstages.com" style="color: #2563eb;">https://comunidad.vackstages.com</a></p>
  <p>Aquí vas a encontrar:</p>
  <ul>
    <li>✔ Estrategias</li>
    <li>✔ Soporte más cercano</li>
    <li>✔ Actualizaciones y oportunidades</li>
  </ul>
  <hr style="border: 1px solid #e2e8f0; margin: 20px 0;" />

  <h2 style="color: #2563eb;">📝 CONTRATO (OBLIGATORIO)</h2>
  <p>Para activar correctamente tu cuenta, debes firmar aquí:</p>
  <p>👉 <a href="https://porfolio.vackstages.com/revendedor/firmacontrato" style="color: #2563eb;">Firmar contrato</a></p>
  <hr style="border: 1px solid #e2e8f0; margin: 20px 0;" />

  <h2 style="color: #2563eb;">📩 SOPORTE</h2>
  <p>Si tienes dudas o problemas, escríbenos directamente y cuéntanos qué quieres construir para ayudarte mejor.</p>
  <hr style="border: 1px solid #e2e8f0; margin: 20px 0;" />

  <p style="font-size: 18px; font-weight: bold; color: #2563eb;">🚀 Bienvenid@ a vackstages — Vamos con todo 💙</p>
</div>`

    const emailRes = await fetch('https://services.leadconnectorhq.com/conversations/messages', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${locationAccessToken}`,
        'Content-Type': 'application/json',
        'Version': '2021-07-28',
      },
      body: JSON.stringify({
        type: 'Email',
        contactId,
        subject: '🚀 Bienvenid@ a vackstages — Tus credenciales de acceso',
        html: emailHtml,
      }),
    })

    if (!emailRes.ok) {
      const errText = await emailRes.text()
      console.error('Failed to send email:', errText)
    } else {
      console.log('Welcome email sent to:', email)
    }

    const emailSent = emailRes.ok

    // Send SMS welcome (best-effort)
    let smsSent = false
    if (phone && contactId) {
      const smsText = `Bienvenid@ a vackstages!

PANEL: https://revendedor.vackstages.com
Usuario: ${email}
Contraseña: ${password}

GOHIGHLEVEL: https://app.gohighlevel.com
(Ingresa con tu email de compra, contraseña por correo)

FORMACION:
- Basico: https://digitaltodoenuno.com/curso-basico
- Avanzado: https://digitaltodoenuno.com/curso-avanzado

COMUNIDAD: https://chat.whatsapp.com/Ch38yGOlvVW5QMCRDaqNpP

VIP (1 mes GRATIS): https://comunidad.vackstages.com

CONTRATO: https://porfolio.vackstages.com/revendedor/firmacontrato

Soporte: escribenos directamente.
Vamos con todo!`

      const smsRes = await fetch('https://services.leadconnectorhq.com/conversations/messages', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${locationAccessToken}`,
          'Content-Type': 'application/json',
          'Version': '2021-07-28',
        },
        body: JSON.stringify({
          type: 'SMS',
          contactId,
          message: smsText,
        }),
      })

      if (smsRes.ok) {
        smsSent = true
        console.log('SMS welcome sent to:', phone)
      } else {
        console.error('Failed to send SMS:', await smsRes.text())
      }
    }

    return { emailSent, tagAdded, smsSent }

  } catch (err) {
    console.error('Error in sendCredentialsAndTag:', err)
    return { emailSent: false, tagAdded: false, error: String(err) }
  }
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
