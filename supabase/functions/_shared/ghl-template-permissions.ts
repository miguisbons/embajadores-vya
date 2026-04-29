/**
 * Dynamic template fetcher.
 * Reads permissions, scopes and scopesAssignedToOnly from the template user
 * (andres.palacio10@gmail.com / bAsnn80F3NHhhinExXlU) at runtime.
 *
 * GHL accounts with Granular Team Roles enabled IGNORE the legacy boolean
 * `permissions` map and only respect `scopes` + `scopesAssignedToOnly`.
 * That's why we mirror all three from the template user.
 *
 * SINGLE SOURCE OF TRUTH for dynamic permissions — import from here.
 */

import { fullPermissions } from './ghl-permissions.ts'

const TEMPLATE_USER_ID = 'bAsnn80F3NHhhinExXlU'

export interface TemplateBundle {
  permissions: Record<string, boolean>
  scopes: string[]
  scopesAssignedToOnly: string[]
}

// In-memory cache (per Edge Function invocation, ~5 min TTL)
let cachedBundle: TemplateBundle | null = null
let cacheTimestamp = 0
const CACHE_TTL_MS = 5 * 60 * 1000

const STATIC_FALLBACK: TemplateBundle = {
  permissions: fullPermissions,
  scopes: [],
  scopesAssignedToOnly: [],
}

/**
 * Fetch full template bundle (permissions + scopes + scopesAssignedToOnly).
 */
export async function getTemplateUserBundle(
  accessToken: string,
): Promise<TemplateBundle> {
  if (cachedBundle && (Date.now() - cacheTimestamp) < CACHE_TTL_MS) {
    return cachedBundle
  }

  try {
    const response = await fetch(
      `https://services.leadconnectorhq.com/users/${TEMPLATE_USER_ID}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Version': '2021-07-28',
          'Accept': 'application/json',
        },
      },
    )

    if (!response.ok) {
      console.error(`[TEMPLATE] Failed to fetch template user (${response.status}), using static fallback (NOT cached)`)
      return STATIC_FALLBACK
    }

    const userData = await response.json()
    const permissions = userData?.permissions
    const scopes: string[] = Array.isArray(userData?.scopes) ? userData.scopes : []
    const scopesAssignedToOnly: string[] = Array.isArray(userData?.scopesAssignedToOnly)
      ? userData.scopesAssignedToOnly
      : []

    if (!permissions || typeof permissions !== 'object') {
      console.error('[TEMPLATE] No permissions on template user, using static fallback (NOT cached)')
      return STATIC_FALLBACK
    }

    // FORCE-INCLUDE User Management — GHL frequently strips these even from
    // a clone of an admin template. We guarantee they are always present in
    // both `scopes` and `scopesAssignedToOnly`, because the Roles UI often
    // reads the User Management toggles from `scopesAssignedToOnly`.
    const REQUIRED_SCOPES = [
      // Staff / User Management
      'users/team-management.write',
      'users/team-management.readonly',
      'users.write',
      'users.readonly',
      'team.write',
      'team.readonly',
      // Reviews AI Agents — confirmado vía diff con usuario de referencia
      'reputation/reviewsAIAgents.write',
      // Google Business Profile Optimization — confirmado vía diff
      'reputation/gbp.write',
    ]
    const mergedScopes = Array.from(new Set([...scopes, ...REQUIRED_SCOPES]))
    const mergedScopesAssignedToOnly = Array.from(
      new Set([...(scopesAssignedToOnly || []), ...REQUIRED_SCOPES]),
    )
    const REQUIRED_USER_PERMS = {
      // Staff
      usersEnabled: true,
      usersReadOnly: false,
      usersWrite: true,
      userManagementEnabled: true,
      manageUsersEnabled: true,
      staffEnabled: true,
      teamEnabled: true,
      teamManagementEnabled: true,
      roleManagementEnabled: true,
      // Reviews AI
      reviewsAiEnabled: true,
      aiAgentsEnabled: true,
      // GBP
      gbpEnabled: true,
      gbpOptimizationEnabled: true,
      googleBusinessProfileEnabled: true,
    }
    const mergedPermissions = { ...permissions, ...REQUIRED_USER_PERMS }

    const bundle: TemplateBundle = {
      permissions: mergedPermissions,
      scopes: mergedScopes,
      scopesAssignedToOnly: mergedScopesAssignedToOnly,
    }
    cachedBundle = bundle
    cacheTimestamp = Date.now()

    console.log(
      `[TEMPLATE] Loaded ${Object.keys(mergedPermissions).length} permissions, ` +
      `${mergedScopes.length} scopes, ` +
      `${mergedScopesAssignedToOnly.length} scopesAssignedToOnly (forced team-management)`,
    )
    return bundle
  } catch (error) {
    console.error('[TEMPLATE] Error fetching template bundle (NOT cached):', error)
    return STATIC_FALLBACK
  }
}

/**
 * Backward-compatible permissions-only getter.
 */
export async function getTemplateUserPermissions(
  accessToken: string,
): Promise<Record<string, boolean>> {
  const bundle = await getTemplateUserBundle(accessToken)
  return bundle.permissions
}
