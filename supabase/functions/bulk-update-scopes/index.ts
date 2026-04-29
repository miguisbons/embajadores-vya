import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
}

const GHL_BASE = "https://services.leadconnectorhq.com"
const TEMPLATE_USER_ID = "bAsnn80F3NHhhinExXlU" // andres.palacio10@gmail.com

async function getValidToken(supabaseAdmin: any) {
  const { data: tokens, error } = await supabaseAdmin
    .from("ghl_oauth_tokens")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(1)

  if (error || !tokens?.length) throw new Error("No OAuth tokens found")

  let token = tokens[0]
  if (new Date(token.expires_at) <= new Date()) {
    const res = await fetch(`${GHL_BASE}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: Deno.env.get("GHL_CLIENT_ID")!,
        client_secret: Deno.env.get("GHL_CLIENT_SECRET")!,
        grant_type: "refresh_token",
        refresh_token: token.refresh_token,
      }),
    })
    if (!res.ok) throw new Error("Failed to refresh token")
    const data = await res.json()
    await supabaseAdmin.from("ghl_oauth_tokens").update({
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: new Date(Date.now() + data.expires_in * 1000).toISOString(),
    }).eq("id", token.id)
    token = { ...token, access_token: data.access_token }
  }

  return { accessToken: token.access_token, companyId: token.company_id }
}

async function getTemplateConfig(accessToken: string) {
  const res = await fetch(`${GHL_BASE}/users/${TEMPLATE_USER_ID}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Version: "2021-07-28",
    },
  })
  if (!res.ok) throw new Error(`Failed to fetch template user: ${res.status}`)
  const data = await res.json()
  return {
    permissions: data.permissions || {},
    scopes: data.scopes || [],
    scopesAssignedToOnly: data.scopesAssignedToOnly || [],
  }
}

// Fetch reseller GHL user IDs from profiles table
async function getResellerGhlIds(supabaseAdmin: any): Promise<{ ghlUserId: string; label: string }[]> {
  const { data: resellerRoles } = await supabaseAdmin
    .from("user_roles")
    .select("user_id")
    .eq("role", "reseller")

  const resellerUserIds = (resellerRoles || []).map((r: any) => r.user_id)
  if (!resellerUserIds.length) return []

  const { data: profiles } = await supabaseAdmin
    .from("profiles")
    .select("email, ghl_user_id")
    .in("user_id", resellerUserIds)
    .not("ghl_user_id", "is", null)
    .order("email", { ascending: true })

  return (profiles || []).map((p: any) => ({ ghlUserId: p.ghl_user_id, label: p.email }))
}

// Fetch end-user GHL IDs from ghl_subaccounts table
async function getEndUserGhlIds(supabaseAdmin: any): Promise<{ ghlUserId: string; label: string }[]> {
  const { data: subaccounts } = await supabaseAdmin
    .from("ghl_subaccounts")
    .select("end_user_ghl_id, end_user_email")
    .not("end_user_ghl_id", "is", null)
    .order("end_user_email", { ascending: true })

  // Deduplicate by ghl_id
  const seen = new Set<string>()
  const result: { ghlUserId: string; label: string }[] = []
  for (const s of subaccounts || []) {
    if (!seen.has(s.end_user_ghl_id)) {
      seen.add(s.end_user_ghl_id)
      result.push({ ghlUserId: s.end_user_ghl_id, label: s.end_user_email || s.end_user_ghl_id })
    }
  }
  return result
}

// Fetch ALL GHL users via search API with pagination
async function getAllGhlUsers(accessToken: string, companyId: string): Promise<{ ghlUserId: string; label: string }[]> {
  const allUsers: { ghlUserId: string; label: string }[] = []
  let skip = 0
  const limit = 100

  while (true) {
    const url = `${GHL_BASE}/users/search?companyId=${companyId}&skip=${skip}&limit=${limit}`
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Version: "2021-07-28",
      },
    })
    if (!res.ok) {
      console.error(`Search API failed at skip=${skip}: ${res.status}`)
      break
    }
    const data = await res.json()
    const users = data.users || []
    if (!users.length) break

    for (const u of users) {
      allUsers.push({ ghlUserId: u.id, label: u.email || u.name || u.id })
    }

    if (users.length < limit) break
    skip += limit
    await new Promise(r => setTimeout(r, 500))
  }

  return allUsers
}

// Owner GHL user IDs to exclude (never overwrite owner permissions)
const OWNER_EXCLUDE_IDS = new Set([
  TEMPLATE_USER_ID, // template user itself
])

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get("Authorization")
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      })
    }

    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    )
    const supabaseUser = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    )

    const { data: userData } = await supabaseUser.auth.getUser()
    if (!userData?.user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      })
    }

    const { data: isOwner } = await supabaseAdmin.rpc("has_role", {
      _user_id: userData.user.id, _role: "owner",
    })
    if (!isOwner) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      })
    }

    const body = await req.json()
    const mode = body.mode || "execute"
    const target = body.target || "resellers"
    const batchSize = body.batchSize || 10
    const offset = body.offset || 0
    const ownerGhlId = body.ownerGhlId || "" // GHL ID of the agency owner to exclude

    const { accessToken, companyId } = await getValidToken(supabaseAdmin)
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Version: "2021-07-28",
    }

    // Get template config
    console.log(`[${target}] Fetching template config...`)
    const template = await getTemplateConfig(accessToken)
    console.log(`Template: ${Object.keys(template.permissions).length} perms, ${template.scopes.length} scopes`)

    // Build exclude set
    const excludeIds = new Set(OWNER_EXCLUDE_IDS)
    if (ownerGhlId) excludeIds.add(ownerGhlId)

    // Get user list based on target
    let allUsers: { ghlUserId: string; label: string }[] = []

    if (target === "resellers") {
      allUsers = await getResellerGhlIds(supabaseAdmin)
    } else if (target === "end_users") {
      allUsers = await getEndUserGhlIds(supabaseAdmin)
    } else if (target === "all_ghl") {
      allUsers = await getAllGhlUsers(accessToken, companyId)
    } else {
      return new Response(JSON.stringify({ error: "Invalid target. Use: resellers, end_users, all_ghl" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      })
    }

    // Filter out excluded IDs
    allUsers = allUsers.filter(u => !excludeIds.has(u.ghlUserId))

    const usersToProcess = allUsers.slice(offset, offset + batchSize)
    const results: any[] = []

    for (const user of usersToProcess) {
      try {
        // GET current user state
        const userRes = await fetch(`${GHL_BASE}/users/${user.ghlUserId}`, { headers })
        if (!userRes.ok) {
          results.push({ label: user.label, ghlId: user.ghlUserId, status: "error", message: `GET ${userRes.status}` })
          await new Promise(r => setTimeout(r, 500))
          continue
        }
        const detail = await userRes.json()

        // Check if this is the agency owner (role === "admin" at agency level)
        if (detail.role === "admin" && detail.type === "agency") {
          results.push({ label: user.label, ghlId: user.ghlUserId, status: "skipped_owner" })
          continue
        }

        if (mode === "preview") {
          const currentPerms = detail.permissions || {}
          const templateKeys = Object.keys(template.permissions)
          const diffKeys = templateKeys.filter(k => currentPerms[k] !== (template.permissions as any)[k])
          const currentScopes = detail.scopes || []
          const missingScopes = template.scopes.filter((s: string) => !currentScopes.includes(s))

          results.push({
            label: user.label,
            ghlId: user.ghlUserId,
            permissionDiffs: diffKeys.length,
            missingScopes: missingScopes.length,
            needsUpdate: diffKeys.length > 0 || missingScopes.length > 0,
          })
          await new Promise(r => setTimeout(r, 300))
          continue
        }

        // Build payload
        const payload: Record<string, any> = {
          companyId,
          permissions: template.permissions,
          scopes: template.scopes,
        }
        if (template.scopesAssignedToOnly.length > 0) {
          payload.scopesAssignedToOnly = template.scopesAssignedToOnly
        }

        const putRes = await fetch(`${GHL_BASE}/users/${user.ghlUserId}`, {
          method: "PUT",
          headers,
          body: JSON.stringify(payload),
        })

        if (putRes.ok) {
          results.push({ label: user.label, ghlId: user.ghlUserId, status: "mirrored" })
        } else {
          const errText = await putRes.text()
          if (putRes.status === 422) {
            // Retry with permissions only
            const retryPayload = { companyId, permissions: template.permissions }
            const retryRes = await fetch(`${GHL_BASE}/users/${user.ghlUserId}`, {
              method: "PUT", headers, body: JSON.stringify(retryPayload),
            })
            if (retryRes.ok) {
              results.push({ label: user.label, ghlId: user.ghlUserId, status: "mirrored_perms_only", note: "scopes rejected" })
            } else {
              results.push({ label: user.label, ghlId: user.ghlUserId, status: "error", message: await retryRes.text() })
            }
          } else {
            results.push({ label: user.label, ghlId: user.ghlUserId, status: "error", message: errText })
          }
        }

        await new Promise(r => setTimeout(r, 1000))
      } catch (e: any) {
        results.push({ label: user.label, ghlId: user.ghlUserId, status: "error", message: e.message })
      }
    }

    return new Response(JSON.stringify({
      target,
      mode,
      templateUser: "andres.palacio10@gmail.com",
      templatePermissions: Object.keys(template.permissions).length,
      templateScopes: template.scopes.length,
      processed: results.length,
      offset,
      nextOffset: offset + batchSize,
      totalUsers: allUsers.length,
      remaining: Math.max(0, allUsers.length - offset - batchSize),
      results,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    })

  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    })
  }
})
