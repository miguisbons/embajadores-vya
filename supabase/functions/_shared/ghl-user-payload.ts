/**
 * Unified GHL user payload builder.
 *
 * SINGLE SOURCE OF TRUTH for building create/update payloads for /users/.
 *
 * Key rules learned the hard way:
 *  - GHL accounts with Granular Team Roles enabled IGNORE the boolean `permissions`
 *    map. Toggles in the UI are driven by `scopes` and `scopesAssignedToOnly`.
 *  - PUT /users/:id REQUIRES `companyId` for agency-token calls. Without it
 *    you get 422 "companyId can't be undefined" and GHL silently strips
 *    fields that came in the same payload (this is what made `users/team-management.*`
 *    look "blocked" — it was just being dropped along with the failed PUT).
 *  - `locationIds` must be present on PUT to keep the user attached to subaccounts.
 *  - `users/team-management.write` and `users/team-management.readonly` ARE valid
 *    for `type: account` users — the official Update User docs list them
 *    explicitly in the allowed enum. They only fail when the PUT itself fails
 *    (422) or when the source bundle didn't include them.
 */

const GHL_BASE = 'https://services.leadconnectorhq.com'

export interface GhlUserBundle {
  permissions: Record<string, boolean>
  scopes: string[]
  scopesAssignedToOnly: string[]
  type?: string
  role?: string
  restrictSubAccount?: boolean
  locationIds?: string[]
}

export async function fetchGhlUser(userId: string, accessToken: string) {
  const r = await fetch(`${GHL_BASE}/users/${userId}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Version: '2021-07-28',
      Accept: 'application/json',
    },
  })
  if (!r.ok) {
    throw new Error(`GHL GET /users/${userId} failed: ${r.status} ${await r.text()}`)
  }
  return await r.json()
}

export async function findGhlUserByEmail(
  email: string,
  accessToken: string,
  companyId: string,
): Promise<any | null> {
  const r = await fetch(
    `${GHL_BASE}/users/search?companyId=${companyId}&query=${encodeURIComponent(email)}&limit=100`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Version: '2021-07-28',
        Accept: 'application/json',
      },
    },
  )
  if (!r.ok) return null
  const data = await r.json()
  return (
    (data?.users || []).find(
      (u: any) => (u.email || '').toLowerCase() === email.toLowerCase(),
    ) || null
  )
}

/**
 * Extract the canonical bundle from a live GHL user record.
 * This is the "source of truth" we will mirror onto another user.
 */
export function extractBundle(user: any): GhlUserBundle {
  const permissions = (user?.permissions && typeof user.permissions === 'object')
    ? { ...user.permissions }
    : {}
  // GHL sometimes returns `locationIds` at root, sometimes under `roles`.
  const locationIds: string[] = Array.isArray(user?.locationIds)
    ? user.locationIds
    : Array.isArray(user?.roles?.locationIds)
      ? user.roles.locationIds
      : Array.isArray(user?.permissions?.locationIds)
        ? user.permissions.locationIds
        : []

  return {
    permissions,
    scopes: Array.isArray(user?.scopes) ? [...user.scopes] : [],
    scopesAssignedToOnly: Array.isArray(user?.scopesAssignedToOnly)
      ? [...user.scopesAssignedToOnly]
      : [],
    type: user?.type ?? user?.roles?.type,
    role: user?.role ?? user?.roles?.role,
    restrictSubAccount:
      typeof user?.restrictSubAccount === 'boolean'
        ? user.restrictSubAccount
        : typeof user?.roles?.restrictSubAccount === 'boolean'
          ? user.roles.restrictSubAccount
          : false,
    locationIds,
  }
}

/**
 * Force-include the User Management scopes in any bundle being sent.
 * GHL accepts these for type:account/role:admin — they only "disappear"
 * when the source bundle never had them.
 */
const ALWAYS_INCLUDE_SCOPES = [
  'users/team-management.write',
  'users/team-management.readonly',
  'users.write',
  'users.readonly',
  'team.write',
  'team.readonly',
]

const ALWAYS_INCLUDE_PERMISSIONS = {
  usersEnabled: true,
  usersWrite: true,
  usersReadOnly: false,
  userManagementEnabled: true,
  manageUsersEnabled: true,
  staffEnabled: true,
  teamEnabled: true,
  teamManagementEnabled: true,
  roleManagementEnabled: true,
}

export function reinforceBundle(bundle: GhlUserBundle): GhlUserBundle {
  return {
    ...bundle,
    permissions: { ...bundle.permissions, ...ALWAYS_INCLUDE_PERMISSIONS },
    scopes: Array.from(new Set([...(bundle.scopes || []), ...ALWAYS_INCLUDE_SCOPES])),
    scopesAssignedToOnly: Array.from(
      new Set([...(bundle.scopesAssignedToOnly || []), ...ALWAYS_INCLUDE_SCOPES]),
    ),
  }
}

export interface BuildPayloadOpts {
  companyId: string
  bundle: GhlUserBundle
  type?: string
  role?: string
  locationIds?: string[]
  /** Identity fields — only required on POST. */
  firstName?: string
  lastName?: string
  email?: string
  phone?: string
  password?: string
}

/**
 * Build a single payload object usable for both POST and PUT.
 * Always includes companyId, type, role, locationIds, permissions, scopes,
 * scopesAssignedToOnly, restrictSubAccount.
 */
export function buildUserPayload(opts: BuildPayloadOpts): Record<string, any> {
  const b = reinforceBundle(opts.bundle)
  const payload: Record<string, any> = {
    companyId: opts.companyId,
    type: opts.type ?? b.type ?? 'account',
    role: opts.role ?? b.role ?? 'admin',
    locationIds: opts.locationIds ?? b.locationIds ?? [],
    permissions: b.permissions,
    scopes: b.scopes,
    scopesAssignedToOnly: b.scopesAssignedToOnly,
    restrictSubAccount: b.restrictSubAccount === true,
  }
  if (opts.firstName) payload.firstName = opts.firstName
  if (opts.lastName) payload.lastName = opts.lastName
  if (opts.email) payload.email = opts.email
  if (opts.phone) payload.phone = opts.phone
  if (opts.password) payload.password = opts.password
  return payload
}

/**
 * Hardening PUT: applies the unified payload to an existing user with retry
 * + logging. Returns the final HTTP status and the verification snapshot.
 */
export async function hardenUser(opts: {
  userId: string
  accessToken: string
  payload: Record<string, any>
  attempts?: number
  delayMs?: number
}): Promise<{ status: number; bodyPreview: string; verification: any | null }> {
  const attempts = opts.attempts ?? 3
  const delayMs = opts.delayMs ?? 2500
  let lastStatus = 0
  let lastText = ''
  for (let i = 1; i <= attempts; i++) {
    const r = await fetch(`${GHL_BASE}/users/${opts.userId}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${opts.accessToken}`,
        'Content-Type': 'application/json',
        Version: '2021-07-28',
        Accept: 'application/json',
      },
      body: JSON.stringify(opts.payload),
    })
    lastStatus = r.status
    lastText = await r.text()
    if (r.ok) break
    if (i < attempts) await new Promise(res => setTimeout(res, delayMs))
  }
  let verification: any | null = null
  try {
    verification = await fetchGhlUser(opts.userId, opts.accessToken)
  } catch (_) {
    verification = null
  }
  return { status: lastStatus, bodyPreview: lastText.slice(0, 800), verification }
}
