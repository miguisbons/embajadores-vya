import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fullPermissions } from '../_shared/ghl-permissions.ts'
import { getTemplateUserPermissions } from '../_shared/ghl-template-permissions.ts'
import { enableSaasMode } from '../_shared/ghl-saas.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Reseller Angel Castañeda - all Hotmart subaccounts are assigned to him
const RESELLER_USER_ID = '2278f389-bcb9-419e-b182-ec02cdf75554'
const RESELLER_GHL_USER_ID = 'f0IjgYRuzd5cn0GQ8rXR'

function sanitizeName(name: string | undefined, fallback: string): string {
  if (!name || name.trim() === '') return fallback
  let sanitized = name.trim()
  if (!/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]/.test(sanitized)) sanitized = fallback
  sanitized = sanitized.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑüÜ\s]/g, '').trim()
  if (!sanitized || !/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]/.test(sanitized)) return fallback
  return sanitized
}

function generateSecurePassword(): string {
  const uppercase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const lowercase = 'abcdefghijklmnopqrstuvwxyz'
  const numbers = '0123456789'
  const special = '!@#$%^&*'
  const allChars = uppercase + lowercase + numbers + special
  let password = ''
  password += uppercase.charAt(Math.floor(Math.random() * uppercase.length))
  password += lowercase.charAt(Math.floor(Math.random() * lowercase.length))
  password += numbers.charAt(Math.floor(Math.random() * numbers.length))
  password += special.charAt(Math.floor(Math.random() * special.length))
  for (let i = 0; i < 12; i++) {
    password += allChars.charAt(Math.floor(Math.random() * allChars.length))
  }
  return password.split('').sort(() => Math.random() - 0.5).join('')
}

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

async function getAccessToken(supabaseAdmin: any) {
  const { data: tokenData, error } = await supabaseAdmin
    .from('ghl_oauth_tokens').select('*').limit(1).single()
  if (error || !tokenData) throw new Error('OAuth connection not established')

  let accessToken = tokenData.access_token
  if (new Date(tokenData.expires_at) <= new Date()) {
    const refreshResult = await refreshAccessToken(tokenData.refresh_token)
    if (!refreshResult.success) throw new Error('Failed to refresh access token')
    accessToken = refreshResult.access_token
    await supabaseAdmin.from('ghl_oauth_tokens').update({
      access_token: refreshResult.access_token,
      refresh_token: refreshResult.refresh_token,
      expires_at: new Date(Date.now() + (refreshResult.expires_in * 1000)).toISOString(),
    }).eq('id', tokenData.id)
  }
  return { accessToken, companyId: tokenData.company_id }
}

async function logWebhookEvent(supabaseAdmin: any, log: {
  event_type: string; buyer_email?: string; buyer_name?: string;
  hotmart_transaction_id?: string; product_name?: string;
  action_taken: string; location_id?: string; error_details?: string; payload: any;
}) {
  await supabaseAdmin.from('hotmart_webhook_logs').insert(log)
}

async function notifyOwner(supabaseAdmin: any, title: string, message: string, metadata: any) {
  await supabaseAdmin.from('owner_notifications').insert({ type: 'hotmart_webhook', title, message, metadata })
}

// Permissions & scopes imported from shared module

// ── PURCHASE APPROVED HANDLER ──
async function handlePurchaseApproved(supabaseAdmin: any, accessToken: string, companyId: string, buyerName: string, buyerEmail: string, buyerPhone: string, productName: string, transactionId: string, payload: any) {
  // 0. Check for duplicates - by transaction ID or by email
  const { data: existingByTx } = await supabaseAdmin
    .from('hotmart_webhook_logs')
    .select('id')
    .eq('hotmart_transaction_id', transactionId)
    .eq('action_taken', 'created')
    .limit(1)
    .maybeSingle()

  if (existingByTx) {
    console.log('Duplicate transaction detected, skipping:', transactionId)
    await logWebhookEvent(supabaseAdmin, { event_type: 'PURCHASE_APPROVED', buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'ignored', error_details: 'Duplicate transaction - already processed', payload })
    return new Response(JSON.stringify({ success: true, action: 'ignored', reason: 'Duplicate transaction' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }

  // Check if a subaccount already exists for this buyer email (existing customer)
  const { data: existingByEmail } = await supabaseAdmin
    .from('ghl_subaccounts')
    .select('ghl_location_id, business_name, status')
    .or(`end_user_email.eq.${buyerEmail},email.eq.${buyerEmail}`)
    .limit(1)
    .maybeSingle()

  if (existingByEmail) {
    console.log('Subaccount already exists for email:', buyerEmail, 'location:', existingByEmail.ghl_location_id)
    // If it was paused, reactivate it
    if (existingByEmail.status === 'paused') {
      console.log('Reactivating paused subaccount:', existingByEmail.ghl_location_id)
      const unpauseRes = await fetch(`https://services.leadconnectorhq.com/saas-api/public-api/pause/${existingByEmail.ghl_location_id}`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-04-15' },
        body: JSON.stringify({ paused: false, companyId }),
      })
      if (unpauseRes.ok) {
        await supabaseAdmin.from('ghl_subaccounts').update({ status: 'active', updated_at: new Date().toISOString() }).eq('ghl_location_id', existingByEmail.ghl_location_id)
        await logWebhookEvent(supabaseAdmin, { event_type: 'PURCHASE_APPROVED', buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'reactivated', location_id: existingByEmail.ghl_location_id, payload })
        await notifyOwner(supabaseAdmin, 'Subcuenta Reactivada (Hotmart)', `La subcuenta "${existingByEmail.business_name}" fue reactivada por nuevo pago de ${buyerEmail}`, { location_id: existingByEmail.ghl_location_id, buyer_email: buyerEmail, source: 'hotmart' })
        return new Response(JSON.stringify({ success: true, action: 'reactivated', locationId: existingByEmail.ghl_location_id }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      } else {
        console.error('Failed to unpause:', await unpauseRes.text())
      }
    }
    // Already active - just ignore
    await logWebhookEvent(supabaseAdmin, { event_type: 'PURCHASE_APPROVED', buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'ignored', error_details: `Subaccount already exists (${existingByEmail.status}): ${existingByEmail.ghl_location_id}`, payload })
    return new Response(JSON.stringify({ success: true, action: 'ignored', reason: 'Subaccount already exists', locationId: existingByEmail.ghl_location_id }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }

  // 1. Create GHL location
  console.log('Creating GHL location for Hotmart buyer:', buyerEmail)
  const locationRes = await fetch('https://services.leadconnectorhq.com/locations/', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
    body: JSON.stringify({
      companyId, name: buyerName || 'Hotmart Client',
      email: buyerEmail, phone: buyerPhone,
      timezone: 'America/Bogota', country: 'CO',
    }),
  })

  if (!locationRes.ok) {
    const errText = await locationRes.text()
    console.error('Failed to create location:', errText)
    await logWebhookEvent(supabaseAdmin, { event_type: 'PURCHASE_APPROVED', buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'error', error_details: `Location creation failed: ${errText}`, payload })
    return new Response(JSON.stringify({ error: 'Failed to create location', details: errText }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }

  const locationData = await locationRes.json()
  const locationId = locationData.location?.id || locationData.id
  console.log('Location created:', locationId)

  // Activar refacturación (SaaS Mode) inmediatamente. No-bloqueante.
  const saasResult = await enableSaasMode(accessToken, companyId, locationId, { source: 'hotmart-webhook' })
  const saasEnabled = saasResult.success

  // 2. Save subaccount in DB assigned to reseller
  await supabaseAdmin.from('ghl_subaccounts').insert({
    user_id: RESELLER_USER_ID, ghl_location_id: locationId,
    business_name: buyerName || 'Hotmart Client', email: buyerEmail,
    phone: buyerPhone, timezone: 'America/Bogota', country: 'CO', status: 'active',
    saas_enabled: saasEnabled,
  })

  // 3. Wait for provisioning then create admin user
  console.log('Waiting 3s for GHL provisioning...')
  await new Promise(r => setTimeout(r, 3000))

  const password = generateSecurePassword()
  const sanitizedFirst = sanitizeName(buyerName.split(' ')[0], 'Usuario')
  const sanitizedLast = sanitizeName(buyerName.split(' ').slice(1).join(' '), 'Cliente')

  // Get dynamic permissions from template user
  const templatePerms = await getTemplateUserPermissions(accessToken)

  const userPayload = {
    companyId, firstName: sanitizedFirst, lastName: sanitizedLast,
    email: buyerEmail, password, type: 'account', role: 'admin',
    permissions: templatePerms, locationIds: [locationId],
  }

  console.log('Creating GHL user for buyer...')
  let userData = null
  let userRes = await fetch('https://services.leadconnectorhq.com/users/', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
    body: JSON.stringify(userPayload),
  })

  if (!userRes.ok) {
    console.error('User creation attempt 1 failed:', await userRes.text())
    console.log('Retrying after 5s...')
    await new Promise(r => setTimeout(r, 5000))
    userRes = await fetch('https://services.leadconnectorhq.com/users/', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
      body: JSON.stringify(userPayload),
    })
    if (userRes.ok) userData = await userRes.json()
    else console.error('User creation attempt 2 failed:', await userRes.text())
  } else {
    userData = await userRes.json()
  }

  // Update end_user info
  if (userData) {
    const ghlUserId = userData.id || userData.userId
    await supabaseAdmin.from('ghl_subaccounts').update({ end_user_email: buyerEmail, end_user_ghl_id: ghlUserId }).eq('ghl_location_id', locationId)
  }

  // 4. Update reseller's GHL user to include new location
  console.log('Updating reseller GHL user to include new location...')
  // First get current locations of the reseller
  const resellerGetRes = await fetch(`https://services.leadconnectorhq.com/users/${RESELLER_GHL_USER_ID}`, {
    method: 'GET',
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Accept': 'application/json', 'Version': '2021-07-28' },
  })

  if (resellerGetRes.ok) {
    const resellerData = await resellerGetRes.json()
    const currentLocations: string[] = resellerData.locations || resellerData.locationIds || []
    if (!currentLocations.includes(locationId)) {
      const updatedLocations = [...currentLocations, locationId]
      const updateRes = await fetch(`https://services.leadconnectorhq.com/users/${RESELLER_GHL_USER_ID}`, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
        body: JSON.stringify({ companyId, type: 'account', role: 'admin', permissions: templatePerms, locationIds: updatedLocations }),
      })
      if (!updateRes.ok) {
        console.error('Failed to update reseller locations:', await updateRes.text())
      } else {
        console.log('Reseller locations updated successfully')
      }
    }
  } else {
    console.error('Failed to get reseller user data:', await resellerGetRes.text())
  }

  // 5. Log and notify
  await logWebhookEvent(supabaseAdmin, { event_type: 'PURCHASE_APPROVED', buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'created', location_id: locationId, payload })
  await notifyOwner(supabaseAdmin, 'Nueva Subcuenta (Hotmart)', `Se creó la subcuenta "${buyerName}" para ${buyerEmail} desde Hotmart`, { location_id: locationId, buyer_email: buyerEmail, product_name: productName, source: 'hotmart' })

  return new Response(JSON.stringify({ success: true, locationId, userCreated: !!userData }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

// ── CANCELLATION HANDLER ──
async function handleCancellation(supabaseAdmin: any, accessToken: string, companyId: string, buyerEmail: string, buyerName: string, eventType: string, transactionId: string, productName: string, payload: any) {
  console.log('Handling cancellation for:', buyerEmail)

  // Find subaccount by buyer email
  const { data: subaccount } = await supabaseAdmin
    .from('ghl_subaccounts')
    .select('*')
    .or(`end_user_email.eq.${buyerEmail},email.eq.${buyerEmail}`)
    .eq('status', 'active')
    .limit(1)
    .maybeSingle()

  if (!subaccount) {
    console.log('No active subaccount found for email:', buyerEmail)
    await logWebhookEvent(supabaseAdmin, { event_type: eventType, buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'ignored', error_details: 'No active subaccount found for this email', payload })
    return new Response(JSON.stringify({ success: true, action: 'ignored', reason: 'No active subaccount found' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }

  // Pause the location via GHL SaaS API
  console.log('Pausing location:', subaccount.ghl_location_id)
  const pauseRes = await fetch(`https://services.leadconnectorhq.com/saas-api/public-api/pause/${subaccount.ghl_location_id}`, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-04-15' },
    body: JSON.stringify({ paused: true, companyId }),
  })

  if (!pauseRes.ok) {
    const errText = await pauseRes.text()
    console.error('Failed to pause location:', errText)
    await logWebhookEvent(supabaseAdmin, { event_type: eventType, buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'error', location_id: subaccount.ghl_location_id, error_details: `Pause failed: ${errText}`, payload })
    return new Response(JSON.stringify({ error: 'Failed to pause location' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }

  // Update DB status
  await supabaseAdmin.from('ghl_subaccounts').update({ status: 'paused', updated_at: new Date().toISOString() }).eq('ghl_location_id', subaccount.ghl_location_id)

  await logWebhookEvent(supabaseAdmin, { event_type: eventType, buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'paused', location_id: subaccount.ghl_location_id, payload })
  await notifyOwner(supabaseAdmin, 'Subcuenta Pausada (Hotmart)', `La subcuenta "${subaccount.business_name}" fue pausada por ${eventType}`, { location_id: subaccount.ghl_location_id, buyer_email: buyerEmail, event_type: eventType, source: 'hotmart' })

  return new Response(JSON.stringify({ success: true, action: 'paused', locationId: subaccount.ghl_location_id }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

// ── MAIN HANDLER ──
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  console.log('Hotmart webhook received:', req.method)

  try {
    // Validate hottok
    const hottok = Deno.env.get('HOTMART_HOTTOK')
    const body = await req.json()

    console.log('Hotmart event:', body.event)

    // Hotmart sends hottok in the HTTP header X-HOTMART-HOTTOK
    const receivedHottok = req.headers.get('X-HOTMART-HOTTOK') || body.hottok || new URL(req.url).searchParams.get('hottok')
    if (!hottok || receivedHottok !== hottok) {
      console.error('Invalid hottok')
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    const eventType = body.event || ''
    const buyerData = body.data?.buyer || {}
    const productData = body.data?.product || body.data?.subscription?.product || {}
    const purchaseData = body.data?.purchase || body.data?.subscription || {}

    const buyerEmail = buyerData.email || ''
    const buyerName = buyerData.name || `${buyerData.first_name || ''} ${buyerData.last_name || ''}`.trim() || ''
    const buyerPhone = buyerData.checkout_phone || buyerData.phone || ''
    const productName = productData.name || ''
    const transactionId = purchaseData.transaction || purchaseData.subscriber_code || body.id || ''

    if (!buyerEmail) {
      console.error('No buyer email in payload')
      await logWebhookEvent(supabaseAdmin, { event_type: eventType, action_taken: 'error', error_details: 'No buyer email found', payload: body })
      return new Response(JSON.stringify({ error: 'No buyer email' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // Get GHL access token
    const { accessToken, companyId } = await getAccessToken(supabaseAdmin)

    // Route by event type
    const purchaseEvents = ['PURCHASE_APPROVED', 'PURCHASE_COMPLETE']
    const cancelEvents = ['PURCHASE_CANCELED', 'PURCHASE_DELAYED', 'SUBSCRIPTION_CANCELLATION', 'PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK']

    if (purchaseEvents.includes(eventType)) {
      return await handlePurchaseApproved(supabaseAdmin, accessToken, companyId, buyerName, buyerEmail, buyerPhone, productName, transactionId, body)
    } else if (cancelEvents.includes(eventType)) {
      return await handleCancellation(supabaseAdmin, accessToken, companyId, buyerEmail, buyerName, eventType, transactionId, productName, body)
    } else {
      console.log('Unhandled event type:', eventType)
      await logWebhookEvent(supabaseAdmin, { event_type: eventType, buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'ignored', payload: body })
      return new Response(JSON.stringify({ success: true, action: 'ignored', event: eventType }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

  } catch (error) {
    console.error('Hotmart webhook error:', error)
    return new Response(JSON.stringify({ error: 'Internal server error', details: String(error) }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
})
