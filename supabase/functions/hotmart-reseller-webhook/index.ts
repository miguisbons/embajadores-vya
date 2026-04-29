import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fullPermissions } from '../_shared/ghl-permissions.ts'
import { getTemplateUserPermissions } from '../_shared/ghl-template-permissions.ts'
import { enableSaasMode } from '../_shared/ghl-saas.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const NOTIFICATION_LOCATION_ID = 'iEaUdbdlOcZGjDdNGcq1'

function sanitizeName(name: string | undefined, fallback: string): string {
  if (!name || name.trim() === '') return fallback
  let sanitized = name.trim()
  if (!/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]/.test(sanitized)) sanitized = fallback
  sanitized = sanitized.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑüÜ\s]/g, '').trim()
  if (!sanitized || !/^[a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]/.test(sanitized)) return fallback
  return sanitized
}

function generateResellerPassword(firstName: string): string {
  // Capitalize first letter, rest lowercase + 123*
  const name = firstName.charAt(0).toUpperCase() + firstName.slice(1).toLowerCase()
  return `${name}123*`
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
  await supabaseAdmin.from('owner_notifications').insert({ type: 'hotmart_reseller_webhook', title, message, metadata })
}

// ── WELCOME EMAIL HTML ──
function buildWelcomeEmailHtml(firstName: string, lastName: string, email: string, password: string): string {
  return `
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
  <p><a href="https://chat.whatsapp.com/Ch38yGOlvVW5QMCRDaqNpP" style="color: #2563eb;">https://chat.whatsapp.com/Ch38yGOlvVW5QMCRDaqNpP</a></p>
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
  <p>👉 <a href="https://porfolio.vackstages.com/revendedor/firmacontrato" style="color: #2563eb;">https://porfolio.vackstages.com/revendedor/firmacontrato</a></p>
  <hr style="border: 1px solid #e2e8f0; margin: 20px 0;" />

  <h2 style="color: #2563eb;">📩 SOPORTE</h2>
  <p>Si tienes dudas o problemas, escríbenos directamente y cuéntanos qué quieres construir para ayudarte mejor.</p>
  <hr style="border: 1px solid #e2e8f0; margin: 20px 0;" />

  <p style="font-size: 18px; font-weight: bold; color: #2563eb;">🚀 Bienvenid@ a vackstages — Vamos con todo 💙</p>
</div>`
}

// ── WELCOME SMS TEXT ──
function buildWelcomeSMS(firstName: string, email: string, password: string): string {
  return `Bienvenid@ a vackstages!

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
}

// ── SEND CREDENTIALS, TAG, EMAIL & SMS ──
async function sendWelcomeNotifications(
  email: string, firstName: string, lastName: string, phone: string | undefined, password: string
): Promise<{ emailSent: boolean; smsSent: boolean; error?: string }> {
  try {
    const apiKey = Deno.env.get('GHL_NOTIFICATION_API_KEY')
    if (!apiKey) {
      console.error('GHL_NOTIFICATION_API_KEY not configured')
      return { emailSent: false, smsSent: false, error: 'Notification API key not configured' }
    }

    // 1. Search or create contact
    const searchRes = await fetch(
      `https://services.leadconnectorhq.com/contacts/?locationId=${NOTIFICATION_LOCATION_ID}&query=${encodeURIComponent(email)}&limit=1`,
      { headers: { 'Authorization': `Bearer ${apiKey}`, 'Version': '2021-07-28', 'Accept': 'application/json' } }
    )

    let contactId: string | null = null

    if (searchRes.ok) {
      const searchData = await searchRes.json()
      const match = (searchData.contacts || []).find((c: any) => c.email?.toLowerCase() === email.toLowerCase())
      if (match) {
        contactId = match.id
        console.log('Found existing contact:', contactId)
        // Add tag
        await fetch(`https://services.leadconnectorhq.com/contacts/${contactId}/tags`, {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
          body: JSON.stringify({ tags: ['revendedor'] }),
        })
      }
    }

    if (!contactId) {
      const createRes = await fetch('https://services.leadconnectorhq.com/contacts/', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
        body: JSON.stringify({
          locationId: NOTIFICATION_LOCATION_ID,
          firstName, lastName, email,
          phone: phone || '',
          tags: ['revendedor'],
        }),
      })
      if (!createRes.ok) {
        const errorText = await createRes.text()
        console.error('Failed to create contact:', errorText)
        // Handle duplicate contact error - extract contactId from error
        try {
          const errorData = JSON.parse(errorText)
          if (errorData.meta?.contactId) {
            contactId = errorData.meta.contactId
            console.log('Using existing contact from duplicate error:', contactId)
            // Add tag to existing contact
            await fetch(`https://services.leadconnectorhq.com/contacts/${contactId}/tags`, {
              method: 'POST',
              headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
              body: JSON.stringify({ tags: ['revendedor'] }),
            })
          }
        } catch (_) { /* ignore parse error */ }
        if (!contactId) {
          return { emailSent: false, smsSent: false, error: 'Failed to create contact' }
        }
      } else {
        const contactData = await createRes.json()
        contactId = contactData.contact?.id || contactData.id
        console.log('Created contact:', contactId)
      }
    }

    // 2. Send email
    let emailSent = false
    const emailHtml = buildWelcomeEmailHtml(firstName, lastName, email, password)
    const emailRes = await fetch('https://services.leadconnectorhq.com/conversations/messages', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
      body: JSON.stringify({
        type: 'Email',
        contactId,
        subject: '🚀 Bienvenid@ a vackstages — Tus credenciales de acceso',
        html: emailHtml,
      }),
    })
    if (emailRes.ok) {
      emailSent = true
      console.log('Welcome email sent to:', email)
    } else {
      console.error('Failed to send email:', await emailRes.text())
    }

    // 3. Send SMS (best-effort)
    let smsSent = false
    if (phone) {
      const smsText = buildWelcomeSMS(firstName, email, password)
      const smsRes = await fetch('https://services.leadconnectorhq.com/conversations/messages', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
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
    } else {
      console.log('No phone provided, skipping SMS')
    }

    return { emailSent, smsSent }
  } catch (err) {
    console.error('Error in sendWelcomeNotifications:', err)
    return { emailSent: false, smsSent: false, error: String(err) }
  }
}

// ── CUSTOM MENU LINK ──
async function createCustomMenuLink(accessToken: string, locationId: string) {
  try {
    const listResponse = await fetch('https://services.leadconnectorhq.com/custom-menus/', {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
    })

    if (listResponse.ok) {
      const listData = await listResponse.json()
      const menus = listData.customMenus || listData.customMenuLinks || listData.links || listData.data || listData.menus || (Array.isArray(listData) ? listData : [])
      const menuArray = Array.isArray(menus) ? menus : []

      const backstageMenus = menuArray.filter((m: any) => m.title === 'Backstage' && m.url === 'https://vya.lovable.app')
      const existing = backstageMenus.length > 1
        ? backstageMenus.reduce((best: any, m: any) => (m.locations?.length || 0) > (best.locations?.length || 0) ? m : best)
        : backstageMenus[0]

      if (existing) {
        const existingLocations: string[] = existing.locations || []
        if (existingLocations.includes(locationId)) return

        await fetch(`https://services.leadconnectorhq.com/custom-menus/${existing.id}`, {
          method: 'PUT',
          headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
          body: JSON.stringify({
            title: existing.title, url: existing.url,
            icon: existing.icon || { name: 'link', fontFamily: 'fas' },
            showOnCompany: existing.showOnCompany ?? false, showOnLocation: existing.showOnLocation ?? true,
            showToAllLocations: existing.showToAllLocations ?? false,
            locations: [...existingLocations, locationId],
            openMode: existing.openMode || 'embedded_page', userRole: existing.userRole || 'all',
          }),
        })
        console.log('Custom menu link updated, added location:', locationId)
        return
      }
    }

    // Create new
    await fetch('https://services.leadconnectorhq.com/custom-menus/', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
      body: JSON.stringify({
        title: 'Backstage', url: 'https://vya.lovable.app',
        icon: { name: 'link', fontFamily: 'fas' },
        showOnCompany: false, showOnLocation: true, showToAllLocations: false,
        locations: [locationId], openMode: 'embedded_page', userRole: 'all',
      }),
    })
    console.log('Custom menu link created for location:', locationId)
  } catch (err) {
    console.error('Error creating custom menu link:', err)
  }
}

// ── PURCHASE APPROVED: CREATE RESELLER ──
async function handlePurchaseApproved(
  supabaseAdmin: any, accessToken: string, companyId: string,
  buyerName: string, buyerEmail: string, buyerPhone: string,
  productName: string, transactionId: string, payload: any
) {
  // 0. Check duplicate transaction
  const { data: existingByTx } = await supabaseAdmin
    .from('hotmart_webhook_logs')
    .select('id')
    .eq('hotmart_transaction_id', transactionId)
    .eq('action_taken', 'reseller_created')
    .limit(1).maybeSingle()

  if (existingByTx) {
    console.log('Duplicate reseller transaction, skipping:', transactionId)
    await logWebhookEvent(supabaseAdmin, { event_type: 'PURCHASE_APPROVED', buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'ignored', error_details: 'Duplicate reseller transaction', payload })
    return new Response(JSON.stringify({ success: true, action: 'ignored', reason: 'Duplicate transaction' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }

  // 1. Check if reseller already exists by email
  const { data: existingProfile } = await supabaseAdmin
    .from('profiles')
    .select('user_id, status')
    .eq('email', buyerEmail)
    .limit(1).maybeSingle()

  if (existingProfile) {
    // Check if they have reseller role
    const { data: existingRole } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', existingProfile.user_id)
      .eq('role', 'reseller')
      .maybeSingle()

    if (existingRole) {
      // Reactivate if inactive
      if (existingProfile.status === 'inactive' || existingProfile.status === 'paused') {
        console.log('Reactivating existing reseller:', buyerEmail)
        await supabaseAdmin.from('profiles').update({ status: 'active' }).eq('user_id', existingProfile.user_id)

        // Reactivate their subaccounts
        const { data: subaccounts } = await supabaseAdmin
          .from('ghl_subaccounts')
          .select('ghl_location_id')
          .eq('user_id', existingProfile.user_id)
          .eq('status', 'paused')

        for (const sub of (subaccounts || [])) {
          await fetch(`https://services.leadconnectorhq.com/saas-api/public-api/pause/${sub.ghl_location_id}`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-04-15' },
            body: JSON.stringify({ paused: false, companyId }),
          })
          await supabaseAdmin.from('ghl_subaccounts').update({ status: 'active' }).eq('ghl_location_id', sub.ghl_location_id)
        }

        await logWebhookEvent(supabaseAdmin, { event_type: 'PURCHASE_APPROVED', buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'reseller_reactivated', payload })
        await notifyOwner(supabaseAdmin, 'Revendedor Reactivado (Hotmart)', `${buyerName} (${buyerEmail}) fue reactivado por nuevo pago`, { buyer_email: buyerEmail, source: 'hotmart_reseller' })
        return new Response(JSON.stringify({ success: true, action: 'reactivated' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
      }

      // Already active reseller
      await logWebhookEvent(supabaseAdmin, { event_type: 'PURCHASE_APPROVED', buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'ignored', error_details: 'Reseller already exists and active', payload })
      return new Response(JSON.stringify({ success: true, action: 'ignored', reason: 'Reseller already active' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }
  }

  // 2. Generate password from first name
  const sanitizedFirst = sanitizeName(buyerName.split(' ')[0], 'Usuario')
  const sanitizedLast = sanitizeName(buyerName.split(' ').slice(1).join(' '), 'Revendedor')
  const password = generateResellerPassword(sanitizedFirst)

  console.log(`Creating reseller: ${buyerEmail}, password pattern: ${sanitizedFirst}123*`)

  // 3. Create Supabase auth user
  const { data: authData, error: authError } = await supabaseAdmin.auth.admin.createUser({
    email: buyerEmail,
    password,
    email_confirm: true,
    user_metadata: { first_name: sanitizedFirst, last_name: sanitizedLast },
  })

  if (authError) {
    console.error('Error creating auth user:', authError)
    await logWebhookEvent(supabaseAdmin, { event_type: 'PURCHASE_APPROVED', buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'error', error_details: `Auth user creation failed: ${authError.message}`, payload })
    return new Response(JSON.stringify({ error: authError.message }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }

  const newUserId = authData.user.id
  console.log(`Auth user created: ${newUserId}`)

  // 4. Update profile with phone
  if (buyerPhone) {
    await supabaseAdmin.from('profiles').update({ phone: buyerPhone }).eq('user_id', newUserId)
  }

  // 5. Assign reseller role
  await supabaseAdmin.from('user_roles').insert({ user_id: newUserId, role: 'reseller' })

  // 6. Create GHL location (base subaccount)
  const businessName = `${sanitizedFirst} ${sanitizedLast} - Revendedor`
  const locationRes = await fetch('https://services.leadconnectorhq.com/locations/', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
    body: JSON.stringify({
      companyId, name: businessName,
      email: buyerEmail, phone: buyerPhone || '',
      timezone: 'America/Bogota', country: 'CO',
    }),
  })

  if (!locationRes.ok) {
    const errText = await locationRes.text()
    console.error('Failed to create GHL location:', errText)
    await logWebhookEvent(supabaseAdmin, { event_type: 'PURCHASE_APPROVED', buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'error', error_details: `Location creation failed: ${errText}`, payload })
    return new Response(JSON.stringify({ error: 'Failed to create location' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }

  const locationData = await locationRes.json()
  const locationId = locationData.location?.id || locationData.id
  console.log('Location created:', locationId)

  // Activar refacturación (SaaS Mode) inmediatamente. No-bloqueante.
  const saasResult = await enableSaasMode(accessToken, companyId, locationId, { source: 'hotmart-reseller-webhook' })
  const saasEnabled = saasResult.success

  // 7. Wait for GHL provisioning
  console.log('Waiting 3s for GHL provisioning...')
  await new Promise(r => setTimeout(r, 3000))

  // 8. Create GHL user
  const templatePerms = await getTemplateUserPermissions(accessToken)
  const ghlUserPayload = {
    companyId, firstName: sanitizedFirst, lastName: sanitizedLast,
    email: buyerEmail, password,
    type: 'account', role: 'admin',
    locationIds: [locationId], permissions: templatePerms,
  }

  let ghlUserId: string | null = null
  let userRes = await fetch('https://services.leadconnectorhq.com/users/', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
    body: JSON.stringify(ghlUserPayload),
  })

  if (!userRes.ok) {
    const errText = await userRes.text()
    console.error('GHL user creation attempt 1 failed:', errText)
    if (errText.includes('could not find the locations')) {
      console.log('Retrying after 5s...')
      await new Promise(r => setTimeout(r, 5000))
      userRes = await fetch('https://services.leadconnectorhq.com/users/', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
        body: JSON.stringify(ghlUserPayload),
      })
      if (userRes.ok) {
        const userData = await userRes.json()
        ghlUserId = userData.id
      }
    } else if (errText.includes('already exists')) {
      // Search existing user
      const searchRes = await fetch(
        `https://services.leadconnectorhq.com/users/search?companyId=${companyId}&query=${encodeURIComponent(buyerEmail)}&limit=10`,
        { headers: { 'Authorization': `Bearer ${accessToken}`, 'Version': '2021-07-28', 'Accept': 'application/json' } }
      )
      if (searchRes.ok) {
        const searchData = await searchRes.json()
        const existing = (searchData.users || []).find((u: any) => u.email?.toLowerCase() === buyerEmail.toLowerCase())
        if (existing) {
          ghlUserId = existing.id
          const existingLocations = existing.permissions?.locationIds || []
          if (!existingLocations.includes(locationId)) {
            await fetch(`https://services.leadconnectorhq.com/users/${ghlUserId}`, {
              method: 'PUT',
              headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-07-28' },
              body: JSON.stringify({ companyId, locationIds: [...existingLocations, locationId], permissions: templatePerms }),
            })
          }
        }
      }
    }
  } else {
    const userData = await userRes.json()
    ghlUserId = userData.id
  }

  console.log('GHL user ID:', ghlUserId)

  // 9. Save to DB
  if (ghlUserId) {
    await supabaseAdmin.from('profiles').update({ ghl_user_id: ghlUserId }).eq('user_id', newUserId)
  }

  await supabaseAdmin.from('ghl_subaccounts').insert({
    user_id: newUserId, ghl_location_id: locationId,
    business_name: businessName, email: buyerEmail,
    phone: buyerPhone || null, timezone: 'America/Bogota', country: 'CO', status: 'active',
    saas_enabled: saasEnabled,
  })

  // 10. Custom menu link (Backstage)
  await createCustomMenuLink(accessToken, locationId)

  // 11. Send welcome email + WhatsApp
  const notifResult = await sendWelcomeNotifications(buyerEmail, sanitizedFirst, sanitizedLast, buyerPhone, password)
  console.log('Welcome notifications result:', notifResult)

  // 12. Log and notify owner
  await logWebhookEvent(supabaseAdmin, { event_type: 'PURCHASE_APPROVED', buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'reseller_created', location_id: locationId, payload })
  await notifyOwner(supabaseAdmin, 'Nuevo Revendedor (Hotmart)', `${sanitizedFirst} ${sanitizedLast} (${buyerEmail}) fue creado como revendedor automáticamente desde Hotmart`, { reseller_id: newUserId, location_id: locationId, ghl_user_id: ghlUserId, source: 'hotmart_reseller', email_sent: notifResult.emailSent, sms_sent: notifResult.smsSent })

  return new Response(JSON.stringify({ success: true, action: 'reseller_created', locationId, ghlUserId, notifications: notifResult }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

// ── CANCELLATION: PAUSE RESELLER ──
async function handleCancellation(
  supabaseAdmin: any, accessToken: string, companyId: string,
  buyerEmail: string, buyerName: string, eventType: string,
  transactionId: string, productName: string, payload: any
) {
  console.log('Handling reseller cancellation for:', buyerEmail)

  // Find reseller profile
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('user_id, first_name, last_name, status')
    .eq('email', buyerEmail)
    .limit(1).maybeSingle()

  if (!profile) {
    await logWebhookEvent(supabaseAdmin, { event_type: eventType, buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'ignored', error_details: 'No profile found for this email', payload })
    return new Response(JSON.stringify({ success: true, action: 'ignored', reason: 'No profile found' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }

  // Verify they have reseller role
  const { data: roleCheck } = await supabaseAdmin
    .from('user_roles')
    .select('role')
    .eq('user_id', profile.user_id)
    .eq('role', 'reseller')
    .maybeSingle()

  if (!roleCheck) {
    await logWebhookEvent(supabaseAdmin, { event_type: eventType, buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'ignored', error_details: 'User is not a reseller', payload })
    return new Response(JSON.stringify({ success: true, action: 'ignored', reason: 'Not a reseller' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }

  // Pause all their subaccounts
  const { data: subaccounts } = await supabaseAdmin
    .from('ghl_subaccounts')
    .select('ghl_location_id, business_name')
    .eq('user_id', profile.user_id)
    .eq('status', 'active')

  let pausedCount = 0
  for (const sub of (subaccounts || [])) {
    const pauseRes = await fetch(`https://services.leadconnectorhq.com/saas-api/public-api/pause/${sub.ghl_location_id}`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'Version': '2021-04-15' },
      body: JSON.stringify({ paused: true, companyId }),
    })
    if (pauseRes.ok) {
      await supabaseAdmin.from('ghl_subaccounts').update({ status: 'paused', updated_at: new Date().toISOString() }).eq('ghl_location_id', sub.ghl_location_id)
      pausedCount++
    } else {
      console.error(`Failed to pause ${sub.ghl_location_id}:`, await pauseRes.text())
    }
  }

  // Set profile inactive
  await supabaseAdmin.from('profiles').update({ status: 'inactive' }).eq('user_id', profile.user_id)

  await logWebhookEvent(supabaseAdmin, { event_type: eventType, buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'reseller_paused', error_details: `Paused ${pausedCount} subaccounts`, payload })
  await notifyOwner(supabaseAdmin, 'Revendedor Pausado (Hotmart)', `${profile.first_name} ${profile.last_name} (${buyerEmail}) fue desactivado por ${eventType}. ${pausedCount} subcuentas pausadas.`, { reseller_id: profile.user_id, buyer_email: buyerEmail, event_type: eventType, paused_count: pausedCount, source: 'hotmart_reseller' })

  return new Response(JSON.stringify({ success: true, action: 'reseller_paused', pausedCount }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

// ── MAIN HANDLER ──
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  console.log('Hotmart reseller webhook received:', req.method)

  try {
    const hottok = Deno.env.get('HOTMART_RESELLER_HOTTOK')
    const body = await req.json()

    console.log('Hotmart reseller event:', body.event)

    const receivedHottok = req.headers.get('X-HOTMART-HOTTOK') || body.hottok || new URL(req.url).searchParams.get('hottok')
    if (!hottok || receivedHottok !== hottok) {
      console.error('Invalid hottok for reseller webhook')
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

    const { accessToken, companyId } = await getAccessToken(supabaseAdmin)

    const purchaseEvents = ['PURCHASE_APPROVED', 'PURCHASE_COMPLETE']
    const cancelEvents = ['PURCHASE_CANCELED', 'PURCHASE_DELAYED', 'SUBSCRIPTION_CANCELLATION', 'PURCHASE_REFUNDED', 'PURCHASE_CHARGEBACK']

    if (purchaseEvents.includes(eventType)) {
      return await handlePurchaseApproved(supabaseAdmin, accessToken, companyId, buyerName, buyerEmail, buyerPhone, productName, transactionId, body)
    } else if (cancelEvents.includes(eventType)) {
      return await handleCancellation(supabaseAdmin, accessToken, companyId, buyerEmail, buyerName, eventType, transactionId, productName, body)
    } else {
      console.log('Unhandled reseller event type:', eventType)
      await logWebhookEvent(supabaseAdmin, { event_type: eventType, buyer_email: buyerEmail, buyer_name: buyerName, hotmart_transaction_id: transactionId, product_name: productName, action_taken: 'ignored', payload: body })
      return new Response(JSON.stringify({ success: true, action: 'ignored', event: eventType }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

  } catch (error) {
    console.error('Hotmart reseller webhook error:', error)
    return new Response(JSON.stringify({ error: 'Internal server error', details: String(error) }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
})
