import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fullPermissions } from '../_shared/ghl-permissions.ts'
import { getTemplateUserPermissions } from '../_shared/ghl-template-permissions.ts'
import { findUserOverride, applyOverrideToPayload } from '../_shared/user-overrides.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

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

const delay = (ms: number) => new Promise(r => setTimeout(r, ms))

async function refreshAccessToken(refreshToken: string) {
  const clientId = Deno.env.get('GHL_CLIENT_ID')
  const clientSecret = Deno.env.get('GHL_CLIENT_SECRET')
  const response = await fetch('https://services.leadconnectorhq.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' },
    body: new URLSearchParams({
      client_id: clientId!, client_secret: clientSecret!,
      grant_type: 'refresh_token', refresh_token: refreshToken,
    }),
  })
  if (!response.ok) return { success: false } as const
  const data = await response.json()
  return { success: true, access_token: data.access_token, refresh_token: data.refresh_token, expires_in: data.expires_in } as const
}

async function searchGhlUserByEmail(email: string, companyId: string, accessToken: string): Promise<any | null> {
  try {
    const res = await fetch(
      `https://services.leadconnectorhq.com/users/search?companyId=${companyId}&query=${encodeURIComponent(email)}&limit=100`,
      { headers: { 'Authorization': `Bearer ${accessToken}`, 'Version': '2021-07-28' } }
    )
    if (!res.ok) return null
    const data = await res.json()
    const users = data.users || []
    return users.find((u: any) => u.email?.toLowerCase() === email.toLowerCase()) || null
  } catch { return null }
}

/** Fetch ALL locations from the GHL agency (paginated) */
async function fetchAllGhlLocations(companyId: string, accessToken: string): Promise<any[]> {
  const allLocations: any[] = []
  let skip = 0
  const limit = 100
  while (true) {
    const res = await fetch(
      `https://services.leadconnectorhq.com/locations/search?companyId=${companyId}&limit=${limit}&skip=${skip}`,
      { headers: { 'Authorization': `Bearer ${accessToken}`, 'Version': '2021-07-28' } }
    )
    if (!res.ok) break
    const data = await res.json()
    const locations = data.locations || []
    allLocations.push(...locations)
    if (locations.length < limit) break
    skip += limit
    await delay(300)
  }
  return allLocations
}

/** Build a map from normalized business name / email -> GHL location ID */
function buildLocationMap(ghlLocations: any[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const loc of ghlLocations) {
    const name = (loc.name || loc.business?.name || '').trim().toLowerCase()
    if (name && loc.id) map.set(name, loc.id)
    const email = (loc.business?.email || loc.email || '').trim().toLowerCase()
    if (email && loc.id) map.set(`email:${email}`, loc.id)
  }
  return map
}

/** Find the matching location ID in the new agency for a DB subaccount */
function findExistingLocationId(sub: any, locationMap: Map<string, string>): string | null {
  const name = (sub.business_name || '').trim().toLowerCase()
  if (name && locationMap.has(name)) return locationMap.get(name)!
  const email = (sub.email || '').trim().toLowerCase()
  if (email && locationMap.has(`email:${email}`)) return locationMap.get(`email:${email}`)!
  return null
}

/** Create a new location (subaccount) in GHL */
async function createGhlLocation(sub: any, companyId: string, accessToken: string): Promise<string> {
  const payload: Record<string, any> = {
    companyId,
    name: sub.business_name,
    email: sub.email,
  }
  if (sub.phone) payload.phone = sub.phone
  if (sub.address) payload.address = sub.address
  if (sub.city) payload.city = sub.city
  if (sub.state) payload.state = sub.state
  if (sub.country) payload.country = sub.country
  if (sub.timezone) payload.timezone = sub.timezone

  const res = await fetch('https://services.leadconnectorhq.com/locations/', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'Version': '2021-07-28',
    },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const errText = await res.text()
    throw new Error(`GHL create location failed (${res.status}): ${errText}`)
  }
  const data = await res.json()
  // GHL returns the location in different shapes
  const locationId = data.id || data.location?.id
  if (!locationId) throw new Error(`No location ID returned: ${JSON.stringify(data)}`)
  return locationId
}

async function createGhlUser(profile: any, locationIds: string[], companyId: string, accessToken: string) {
  const override = findUserOverride(profile.email)
  let payload: Record<string, any> = {
    companyId,
    firstName: profile.first_name,
    lastName: profile.last_name,
    email: profile.email,
    password: generateSecurePassword(),
    type: 'account',
    role: 'admin',
    locationIds,
  }
  if (profile.phone) payload.phone = profile.phone
  if (override) {
    console.log(`[OVERRIDE] Applying for ${profile.email}`)
    const overridden = applyOverrideToPayload(override, payload)
    payload = { ...payload, ...overridden }
    if (!override.type) payload.type = 'account'
  }

  const res = await fetch('https://services.leadconnectorhq.com/users/', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const errText = await res.text()
    throw new Error(`GHL create user failed (${res.status}): ${errText}`)
  }
  return await res.json()
}

async function updateGhlUserLocations(ghlUserId: string, locationIds: string[], companyId: string, accessToken: string) {
  const templatePerms = await getTemplateUserPermissions(accessToken)
  const payload = {
    companyId,
    type: 'account',
    role: 'admin',
    permissions: templatePerms,
    locationIds,
  }
  const res = await fetch(`https://services.leadconnectorhq.com/users/${ghlUserId}`, {
    method: 'PUT',
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const errText = await res.text()
    throw new Error(`GHL update user failed: ${errText}`)
  }
  return await res.json()
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!

    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }
    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, { global: { headers: { Authorization: authHeader } } })
    const { data: { user } } = await supabaseUser.auth.getUser()
    if (!user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    const { data: ownerCheck } = await supabaseAdmin.from('user_roles').select('role').eq('user_id', user.id).eq('role', 'owner').maybeSingle()
    if (!ownerCheck) {
      return new Response(JSON.stringify({ error: 'Solo el owner puede ejecutar la restauración' }), { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    const body = await req.json().catch(() => ({}))
    const mode = body.mode || 'preview'
    const batchSize = body.batchSize || 5
    const offset = body.offset || 0

    // Get OAuth token
    const { data: tokenData, error: tokenError } = await supabaseAdmin.from('ghl_oauth_tokens').select('*').limit(1).single()
    if (tokenError || !tokenData) {
      return new Response(JSON.stringify({ error: 'No hay conexión OAuth activa.' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    let accessToken = tokenData.access_token
    let currentRefreshToken = tokenData.refresh_token
    if (new Date(tokenData.expires_at) <= new Date()) {
      const refreshResult = await refreshAccessToken(currentRefreshToken)
      if (!refreshResult.success) {
        return new Response(JSON.stringify({ error: 'Token expirado y no se pudo renovar' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }
      accessToken = refreshResult.access_token
      currentRefreshToken = refreshResult.refresh_token
      await supabaseAdmin.from('ghl_oauth_tokens').update({
        access_token: refreshResult.access_token,
        refresh_token: refreshResult.refresh_token,
        expires_at: new Date(Date.now() + (refreshResult.expires_in * 1000)).toISOString(),
      }).eq('id', tokenData.id)
    }

    const companyId = tokenData.company_id!

    // Fetch ALL existing locations from the new GHL agency
    console.log('Fetching all locations from new agency...')
    const ghlLocations = await fetchAllGhlLocations(companyId, accessToken)
    console.log(`Found ${ghlLocations.length} locations in new agency`)
    const locationMap = buildLocationMap(ghlLocations)
    // Also build a Set of existing location IDs for quick lookup
    const existingLocationIds = new Set(ghlLocations.map((l: any) => l.id))

    // Get all resellers from DB
    const { data: allResellers } = await supabaseAdmin
      .from('user_roles').select('user_id').eq('role', 'reseller')
    const resellerUserIds = (allResellers || []).map(r => r.user_id)

    const { data: allProfiles } = await supabaseAdmin
      .from('profiles').select('*').in('user_id', resellerUserIds).order('created_at')

    const { data: allSubaccounts } = await supabaseAdmin
      .from('ghl_subaccounts').select('*')

    const totalResellers = allProfiles?.length || 0

    // Build reseller -> subaccounts map
    const resellerSubaccounts: Record<string, any[]> = {}
    for (const sub of (allSubaccounts || [])) {
      if (!resellerSubaccounts[sub.user_id]) resellerSubaccounts[sub.user_id] = []
      resellerSubaccounts[sub.user_id].push(sub)
    }

    if (mode === 'preview') {
      const resellersWithSubs = (allProfiles || []).map(p => {
        const subs = resellerSubaccounts[p.user_id] || []
        let alreadyInNewAgency = 0
        let needsCreation = 0
        for (const s of subs) {
          const existingId = findExistingLocationId(s, locationMap)
          if (existingId || existingLocationIds.has(s.ghl_location_id)) {
            alreadyInNewAgency++
          } else {
            needsCreation++
          }
        }
        return {
          email: p.email,
          name: `${p.first_name} ${p.last_name}`,
          currentGhlId: p.ghl_user_id,
          subaccountCount: subs.length,
          alreadyInNewAgency,
          needsCreation,
        }
      })
      const totalNeedsCreation = resellersWithSubs.reduce((sum, r) => sum + r.needsCreation, 0)
      const totalAlreadyExists = resellersWithSubs.reduce((sum, r) => sum + r.alreadyInNewAgency, 0)
      return new Response(JSON.stringify({
        mode: 'preview',
        totalResellers,
        totalSubaccounts: allSubaccounts?.length || 0,
        ghlLocationsInNewAgency: ghlLocations.length,
        totalNeedsCreation,
        totalAlreadyExists,
        resellers: resellersWithSubs,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // ===== EXECUTE MODE =====
    const batch = (allProfiles || []).slice(offset, offset + batchSize)
    const log: any[] = []
    let usersCreated = 0, usersReused = 0, usersUpdated = 0
    let locationsCreated = 0, locationsReused = 0
    let errors = 0, skipped = 0

    for (const profile of batch) {
      try {
        const subs = resellerSubaccounts[profile.user_id] || []

        if (subs.length === 0) {
          log.push({ email: profile.email, action: 'skipped', reason: 'No subaccounts in DB' })
          skipped++
          continue
        }

        // --- STEP 1: Create or find each subaccount location ---
        const resolvedLocationIds: string[] = []
        const locationLog: any[] = []

        for (const sub of subs) {
          try {
            // Check if location already exists in new agency by name/email match
            const existingId = findExistingLocationId(sub, locationMap)
            if (existingId) {
              resolvedLocationIds.push(existingId)
              locationLog.push({ name: sub.business_name, action: 'reused_by_match', locationId: existingId })
              // Update DB with the correct new location ID
              if (sub.ghl_location_id !== existingId) {
                await supabaseAdmin.from('ghl_subaccounts').update({ ghl_location_id: existingId }).eq('id', sub.id)
              }
              locationsReused++
              continue
            }

            // Check if current ghl_location_id already exists in new agency (from previous run)
            if (existingLocationIds.has(sub.ghl_location_id)) {
              resolvedLocationIds.push(sub.ghl_location_id)
              locationLog.push({ name: sub.business_name, action: 'already_exists', locationId: sub.ghl_location_id })
              locationsReused++
              continue
            }

            // Create new location
            const newLocationId = await createGhlLocation(sub, companyId, accessToken)
            resolvedLocationIds.push(newLocationId)
            locationLog.push({ name: sub.business_name, action: 'created', locationId: newLocationId })

            // Update DB with new location ID
            await supabaseAdmin.from('ghl_subaccounts').update({ ghl_location_id: newLocationId }).eq('id', sub.id)

            // Add to maps for future lookups within this batch
            const normalizedName = (sub.business_name || '').trim().toLowerCase()
            if (normalizedName) locationMap.set(normalizedName, newLocationId)
            existingLocationIds.add(newLocationId)

            locationsCreated++
            await delay(400) // Rate limit
          } catch (locErr: any) {
            locationLog.push({ name: sub.business_name, action: 'create_failed', error: locErr.message })
            errors++
          }
        }

        const uniqueLocationIds = [...new Set(resolvedLocationIds)]

        if (uniqueLocationIds.length === 0) {
          log.push({ email: profile.email, action: 'skipped', reason: 'No locations could be resolved', locations: locationLog })
          skipped++
          continue
        }

        // --- STEP 2: Create or update the reseller's GHL user ---
        const existingUser = await searchGhlUserByEmail(profile.email, companyId, accessToken)
        await delay(500)

        let ghlUserId: string

        if (existingUser) {
          ghlUserId = existingUser.id
          try {
            const existingLocIds = existingUser.roles?.locationIds || []
            const mergedLocIds = [...new Set([...existingLocIds, ...uniqueLocationIds])]
            await updateGhlUserLocations(ghlUserId, mergedLocIds, companyId, accessToken)
            usersReused++
            usersUpdated++
            log.push({
              email: profile.email, action: 'user_reused_and_updated', ghlUserId,
              locationCount: mergedLocIds.length, newLocationsAdded: uniqueLocationIds.length,
              locations: locationLog,
            })
          } catch (updateErr: any) {
            // Fallback: minimal update
            try {
              const minRes = await fetch(`https://services.leadconnectorhq.com/users/${ghlUserId}`, {
                method: 'PUT',
                headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
                body: JSON.stringify({ companyId, locationIds: uniqueLocationIds }),
              })
              if (minRes.ok) {
                usersReused++
                usersUpdated++
                log.push({ email: profile.email, action: 'user_reused_minimal_update', ghlUserId, locationCount: uniqueLocationIds.length, locations: locationLog })
              } else {
                const errText = await minRes.text()
                log.push({ email: profile.email, action: 'user_update_failed', ghlUserId, error: updateErr.message, minimalError: errText, locations: locationLog })
                errors++
              }
            } catch {
              log.push({ email: profile.email, action: 'user_update_failed', ghlUserId, error: updateErr.message, locations: locationLog })
              errors++
            }
          }
        } else {
          // Create new user
          try {
            const result = await createGhlUser(profile, uniqueLocationIds, companyId, accessToken)
            ghlUserId = result.id
            usersCreated++
            log.push({ email: profile.email, action: 'user_created', ghlUserId, locationCount: uniqueLocationIds.length, locations: locationLog })
          } catch (createErr: any) {
            const errMsg = createErr.message || ''
            if (errMsg.includes('does not have access to this feature')) {
              const refreshResult = await refreshAccessToken(currentRefreshToken)
              if (refreshResult.success) {
                accessToken = refreshResult.access_token
                currentRefreshToken = refreshResult.refresh_token
                await supabaseAdmin.from('ghl_oauth_tokens').update({
                  access_token: refreshResult.access_token,
                  refresh_token: refreshResult.refresh_token,
                  expires_at: new Date(Date.now() + (refreshResult.expires_in * 1000)).toISOString(),
                }).eq('id', tokenData.id)
                try {
                  const retryResult = await createGhlUser(profile, uniqueLocationIds, companyId, accessToken)
                  ghlUserId = retryResult.id
                  usersCreated++
                  log.push({ email: profile.email, action: 'user_created_after_refresh', ghlUserId, locationCount: uniqueLocationIds.length, locations: locationLog })
                } catch (retryErr: any) {
                  log.push({ email: profile.email, action: 'user_create_failed', error: retryErr.message, locations: locationLog })
                  errors++
                  await delay(500)
                  continue
                }
              } else {
                log.push({ email: profile.email, action: 'user_create_failed', error: 'Token refresh failed', locations: locationLog })
                errors++
                continue
              }
            } else {
              log.push({ email: profile.email, action: 'user_create_failed', error: errMsg, locations: locationLog })
              errors++
              await delay(500)
              continue
            }
          }
        }

        // --- STEP 3: Update DB with new ghl_user_id and end_user_ghl_id ---
        await supabaseAdmin.from('profiles').update({ ghl_user_id: ghlUserId }).eq('user_id', profile.user_id)

        for (const sub of subs) {
          await supabaseAdmin.from('ghl_subaccounts').update({ end_user_ghl_id: ghlUserId }).eq('id', sub.id)
        }

        await delay(500)
      } catch (err: any) {
        log.push({ email: profile.email, action: 'error', error: err.message })
        errors++
      }
    }

    const hasMore = (offset + batchSize) < totalResellers
    return new Response(JSON.stringify({
      mode: 'execute',
      batch: { offset, size: batch.length, totalResellers },
      results: { usersCreated, usersReused, usersUpdated, locationsCreated, locationsReused, errors, skipped },
      hasMore,
      nextOffset: hasMore ? offset + batchSize : null,
      log,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  } catch (error: any) {
    console.error('Bulk restore error:', error)
    return new Response(JSON.stringify({ error: error.message || 'Internal server error' }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
})
