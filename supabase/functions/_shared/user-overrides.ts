/**
 * Per-user override rules for GHL user updates.
 * When a user matches an override, ALL functions that update GHL users
 * MUST apply these overrides instead of the default values.
 * 
 * SINGLE SOURCE OF TRUTH — import from here, never hardcode overrides.
 */

const GHL_BASE = "https://services.leadconnectorhq.com";

export interface UserOverride {
  email: string;
  type: 'agency' | 'account';
  role: 'admin' | 'user';
  extraPermissions: Record<string, boolean>;
  restrictSubAccount: boolean;
  /** If set, permissions will be cloned from this user's live GHL config */
  templateEmail?: string;
}

export const USER_OVERRIDES: UserOverride[] = [
  {
    email: 'pulrel4@gmail.com',
    type: 'agency',
    role: 'admin',
    extraPermissions: {
      subAccountTransfersEnabled: true,
      subAccountsEnabled: true,
      locationBillingEnabled: true,
    },
    restrictSubAccount: false,
    templateEmail: 'miniaireacondicionado@gmail.com',
  },
];

/**
 * Find override for a given email (case-insensitive).
 */
export function findUserOverride(email: string): UserOverride | null {
  return USER_OVERRIDES.find(o => o.email.toLowerCase() === email.toLowerCase()) || null;
}

/**
 * Fetch the live permissions from a template user in GHL.
 * Returns only permissions + restrictSubAccount (NOT type/role — those stay from the override).
 */
export async function getTemplatePermissions(
  templateEmail: string,
  accessToken: string,
  companyId: string,
): Promise<{ permissions: Record<string, any>; restrictSubAccount: boolean; templateUserId: string } | null> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
    Version: "2021-07-28",
  };

  // Search for the template user
  const searchRes = await fetch(
    `${GHL_BASE}/users/search?companyId=${companyId}&query=${encodeURIComponent(templateEmail)}&limit=100`,
    { headers },
  );

  if (!searchRes.ok) {
    console.error(`[TEMPLATE] Failed to search for template user ${templateEmail}: ${searchRes.status}`);
    return null;
  }

  const searchData = await searchRes.json();
  const templateUser = searchData.users?.find(
    (u: any) => u.email?.toLowerCase() === templateEmail.toLowerCase(),
  );

  if (!templateUser) {
    console.error(`[TEMPLATE] Template user ${templateEmail} not found in GHL`);
    return null;
  }

  // Get full user details
  const userRes = await fetch(`${GHL_BASE}/users/${templateUser.id}`, { headers });
  if (!userRes.ok) {
    console.error(`[TEMPLATE] Failed to read template user ${templateUser.id}: ${userRes.status}`);
    return null;
  }

  const userData = await userRes.json();
  const permissions = userData?.permissions || {};
  const restrictSubAccount = userData?.restrictSubAccount === true ? true : false;

  console.log(`[TEMPLATE] Cloned permissions from ${templateEmail} (${templateUser.id}): ${Object.keys(permissions).length} keys, restrictSubAccount=${restrictSubAccount}`);

  return {
    permissions,
    restrictSubAccount,
    templateUserId: templateUser.id,
  };
}

/**
 * Apply override to a GHL user update payload.
 * Merges override permissions on top of provided permissions.
 * If templatePermissions are provided, uses those as the base.
 */
export function applyOverrideToPayload(
  override: UserOverride,
  basePayload: {
    type?: string;
    role?: string;
    permissions?: Record<string, any>;
    restrictSubAccount?: boolean;
  },
  templatePermissions?: Record<string, any>,
): {
  type: string;
  role: string;
  permissions: Record<string, any>;
  restrictSubAccount: boolean;
} {
  const basePerms = templatePermissions || basePayload.permissions || {};
  return {
    type: override.type,
    role: override.role,
    permissions: {
      ...basePerms,
      ...override.extraPermissions,
    },
    restrictSubAccount: override.restrictSubAccount,
  };
}
