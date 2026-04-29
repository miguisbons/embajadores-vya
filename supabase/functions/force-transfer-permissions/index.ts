import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { fullPermissions } from "../_shared/ghl-permissions.ts";
import { getTemplateUserPermissions } from "../_shared/ghl-template-permissions.ts";
import { findUserOverride, getTemplatePermissions } from "../_shared/user-overrides.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const GHL_BASE = "https://services.leadconnectorhq.com";
const TRANSFER_SCOPES = [
  "internaltools.location-transfer.readonly",
  "internaltools.location-transfer.write",
];

interface StepResult {
  step: string;
  status: "success" | "error" | "skipped" | "warning";
  message: string;
  data?: any;
}

interface VerificationState {
  active: boolean;
  blockReason: string | null;
  type: string | null;
  role: string | null;
  restrictSubAccount: boolean;
  subAccountTransfersEnabled: boolean;
  subAccountsEnabled: boolean;
  locationCount: number;
  scopesAssignedToOnly: string[];
}

interface Strategy {
  id: string;
  label: string;
  includeLocationIds: boolean;
  granularMode: "keep" | "clear" | "force_transfer";
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function uniqueScopes(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function hasTransferScope(scopes: string[]): boolean {
  return scopes.includes("internaltools.location-transfer.write");
}

async function getValidToken(supabaseAdmin: any): Promise<{ accessToken: string; companyId: string }> {
  const { data: tokens, error } = await supabaseAdmin
    .from("ghl_oauth_tokens")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(1);

  if (error || !tokens?.length) throw new Error("No OAuth tokens found");

  let token = tokens[0];
  if (new Date(token.expires_at) <= new Date()) {
    const clientId = Deno.env.get("GHL_CLIENT_ID");
    const clientSecret = Deno.env.get("GHL_CLIENT_SECRET");

    const refreshRes = await fetch(`${GHL_BASE}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId!,
        client_secret: clientSecret!,
        grant_type: "refresh_token",
        refresh_token: token.refresh_token,
      }),
    });

    if (!refreshRes.ok) throw new Error("Failed to refresh token");

    const refreshData = await refreshRes.json();
    await supabaseAdmin
      .from("ghl_oauth_tokens")
      .update({
        access_token: refreshData.access_token,
        refresh_token: refreshData.refresh_token,
        expires_at: new Date(Date.now() + refreshData.expires_in * 1000).toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", token.id);

    token = { ...token, access_token: refreshData.access_token };
  }

  return { accessToken: token.access_token, companyId: token.company_id };
}

async function authenticateOwner(req: Request) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw { status: 401, message: "Unauthorized" };
  }

  const supabaseAdmin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  const supabaseUser = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } }
  );

  const { data: userData, error: userError } = await supabaseUser.auth.getUser();
  if (userError || !userData?.user) {
    throw { status: 401, message: "Unauthorized" };
  }

  const { data: isOwner } = await supabaseAdmin.rpc("has_role", {
    _user_id: userData.user.id,
    _role: "owner",
  });

  if (!isOwner) {
    throw { status: 403, message: "Forbidden - owners only" };
  }

  return supabaseAdmin;
}

async function findGhlUserByEmail(
  headers: Record<string, string>,
  companyId: string,
  email: string,
) {
  const searchRes = await fetch(
    `${GHL_BASE}/users/search?companyId=${companyId}&query=${encodeURIComponent(email)}&limit=100`,
    { headers },
  );

  if (!searchRes.ok) {
    const body = await searchRes.text();
    throw new Error(`GHL user search failed (${searchRes.status}): ${body.slice(0, 300)}`);
  }

  const searchData = await searchRes.json();
  return searchData.users?.find((u: any) => u.email?.toLowerCase() === email.toLowerCase()) || null;
}

async function getAllLocationIds(headers: Record<string, string>, companyId: string): Promise<string[]> {
  const locsRes = await fetch(`${GHL_BASE}/locations/search?companyId=${companyId}&limit=100`, { headers });
  if (!locsRes.ok) return [];
  const locsData = await locsRes.json();
  return locsData.locations?.map((l: any) => l.id) || [];
}

async function verifyState(headers: Record<string, string>, userId: string): Promise<VerificationState> {
  const verifyRes = await fetch(`${GHL_BASE}/users/${userId}`, { headers });
  if (!verifyRes.ok) {
    return {
      active: false,
      blockReason: `verify_http_${verifyRes.status}`,
      type: null,
      role: null,
      restrictSubAccount: false,
      subAccountTransfersEnabled: false,
      subAccountsEnabled: false,
      locationCount: 0,
      scopesAssignedToOnly: [],
    };
  }

  const userData = await verifyRes.json();
  const perms = userData?.permissions || {};

  const type = userData?.type ?? userData?.roles?.type ?? null;
  const role = userData?.role ?? userData?.roles?.role ?? null;
  const restrictSubAccount = (userData?.restrictSubAccount ?? userData?.roles?.restrictSubAccount) === true;
  const subAccountTransfersEnabled = perms.subAccountTransfersEnabled === true;
  const subAccountsEnabled = perms.subAccountsEnabled === true;
  const locationCount = Array.isArray(userData?.locationIds) ? userData.locationIds.length : 0;
  const scopesAssignedToOnly = Array.isArray(userData?.scopesAssignedToOnly)
    ? userData.scopesAssignedToOnly
    : [];

  const isAgencyAdmin = type === "agency" && role === "admin";

  let blockReason: string | null = null;
  if (!subAccountTransfersEnabled) blockReason = "classic_permission_failed";
  else if (!isAgencyAdmin) blockReason = "not_agency_admin";
  else if (restrictSubAccount) blockReason = "restrict_sub_account";

  return {
    active: subAccountTransfersEnabled && isAgencyAdmin && !restrictSubAccount,
    blockReason,
    type,
    role,
    restrictSubAccount,
    subAccountTransfersEnabled,
    subAccountsEnabled,
    locationCount,
    scopesAssignedToOnly,
  };
}

function buildPayload(
  companyId: string,
  locationIds: string[],
  currentScopes: string[],
  type: string,
  role: string,
  permissions: Record<string, any>,
  restrictSubAccount: boolean,
  strategy: Strategy,
): Record<string, any> {
  const payload: Record<string, any> = {
    companyId,
    type,
    role,
    permissions,
    restrictSubAccount,
  };

  if (strategy.includeLocationIds) {
    payload.locationIds = locationIds;
  }

  if (strategy.granularMode === "clear") {
    payload.scopesAssignedToOnly = [];
  }

  if (strategy.granularMode === "force_transfer") {
    payload.scopesAssignedToOnly = uniqueScopes([
      ...currentScopes,
      ...TRANSFER_SCOPES,
    ]);
  }

  return payload;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseAdmin = await authenticateOwner(req);

    const { email } = await req.json();
    if (!email?.trim()) {
      return new Response(JSON.stringify({ error: "Email is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const targetEmail = email.trim().toLowerCase();
    const steps: StepResult[] = [];

    const { accessToken, companyId } = await getValidToken(supabaseAdmin);
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Version: "2021-07-28",
    };

    const override = findUserOverride(targetEmail);
    if (override) {
      steps.push({
        step: "Override detectado",
        status: "success",
        message: `Override activo para ${targetEmail}: type=${override.type}, role=${override.role}, restrictSubAccount=${override.restrictSubAccount}`,
      });
    }

    const user = await findGhlUserByEmail(headers, companyId, targetEmail);
    if (!user) {
      steps.push({
        step: "Buscar usuario",
        status: "error",
        message: `No se encontró ${targetEmail} en GHL. Usa primero 'Forzar Permisos'.`,
      });
      return new Response(JSON.stringify({ steps, effective_state: "blocked_external", block_reason: "user_not_found" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    steps.push({
      step: "Buscar usuario",
      status: "success",
      message: `Usuario encontrado: ${user.name || targetEmail} (${user.id})`,
      data: { userId: user.id },
    });

    const locationIds = await getAllLocationIds(headers, companyId);
    steps.push({
      step: "Obtener ubicaciones",
      status: locationIds.length > 0 ? "success" : "warning",
      message: `${locationIds.length} ubicaciones disponibles para asignar.`,
    });

    let templatePermissions: Record<string, any> | null = null;
    if (override?.templateEmail) {
      const template = await getTemplatePermissions(override.templateEmail, accessToken, companyId);
      if (template) {
        templatePermissions = template.permissions;
        steps.push({
          step: "Plantilla Owner",
          status: "success",
          message: `Permisos clonados desde ${override.templateEmail}.`,
          data: {
            templateEmail: override.templateEmail,
            templateUserId: template.templateUserId,
            templatePermissionCount: Object.keys(template.permissions || {}).length,
          },
        });
      } else {
        steps.push({
          step: "Plantilla Owner",
          status: "warning",
          message: `No se pudo leer plantilla ${override.templateEmail}; se usan permisos base.`,
        });
      }
    }

    const forcedType = override?.type || "agency";
    const forcedRole = override?.role || "admin";
    const forcedRestrictSubAccount = override?.restrictSubAccount ?? false;
    // Get dynamic permissions from template user
    const templatePerms = await getTemplateUserPermissions(accessToken);
    const mergedPermissions = {
      ...templatePerms,
      ...(templatePermissions || {}),
      ...(override?.extraPermissions || {}),
      subAccountTransfersEnabled: true,
      subAccountsEnabled: true,
      locationBillingEnabled: true,
    };

    const initialVerification = await verifyState(headers, user.id);
    steps.push({
      step: "Estado inicial",
      status: "success",
      message: "Lectura inicial del usuario antes de intentar estrategias.",
      data: {
        type: initialVerification.type,
        role: initialVerification.role,
        restrictSubAccount: initialVerification.restrictSubAccount,
        subAccountTransfersEnabled: initialVerification.subAccountTransfersEnabled,
        subAccountsEnabled: initialVerification.subAccountsEnabled,
        scopesAssignedToOnly: initialVerification.scopesAssignedToOnly,
        scopesCount: initialVerification.scopesAssignedToOnly.length,
      },
    });

    const strategies: Strategy[] = [
      {
        id: "classic_with_locations",
        label: "Payload clásico + locationIds",
        includeLocationIds: true,
        granularMode: "keep",
      },
      {
        id: "clear_granular",
        label: "Payload + limpiar scopes granulares",
        includeLocationIds: true,
        granularMode: "clear",
      },
      {
        id: "force_transfer_scopes",
        label: "Payload + forzar scopes de transferencias",
        includeLocationIds: true,
        granularMode: "force_transfer",
      },
      {
        id: "force_transfer_no_locations",
        label: "Payload + scopes transferencias (sin locationIds)",
        includeLocationIds: false,
        granularMode: "force_transfer",
      },
    ];

    // Step 0: Try to disable Enhanced Security at company level
    try {
      const companyGetRes = await fetch(`${GHL_BASE}/companies/${companyId}`, { headers });
      if (companyGetRes.ok) {
        const companyData = await companyGetRes.json();
        const company = companyData?.company || companyData;
        
        // Try to disable enhanced security settings
        const companyUpdatePayload: Record<string, any> = {
          name: company?.name || "Agency",
        };
        
        // Attempt to disable granular permissions enforcement
        if (company?.settings) {
          companyUpdatePayload.settings = {
            ...company.settings,
            enableEnhancedSecurity: false,
            enableGranularPermissions: false,
          };
        } else {
          companyUpdatePayload.settings = {
            enableEnhancedSecurity: false,
            enableGranularPermissions: false,
          };
        }

        const companyUpdateRes = await fetch(`${GHL_BASE}/companies/${companyId}`, {
          method: "PUT",
          headers,
          body: JSON.stringify(companyUpdatePayload),
        });

        steps.push({
          step: "Desactivar Enhanced Security (compañía)",
          status: companyUpdateRes.ok ? "success" : "warning",
          message: companyUpdateRes.ok
            ? "PUT a compañía exitoso — Enhanced Security desactivado."
            : `PUT a compañía: ${companyUpdateRes.status}. Puede que no afecte los scopes granulares.`,
        });
      }
    } catch (e: any) {
      steps.push({
        step: "Desactivar Enhanced Security (compañía)",
        status: "warning",
        message: `Error: ${e.message}`,
      });
    }

    let finalVerification: VerificationState = initialVerification;

    // === ESTRATEGIA GANADORA: Copiar scopes completos del Owner ===
    let ownerScopes: string[] = [];
    const ownerEmail = override?.templateEmail || "miniaireacondicionado@gmail.com";
    try {
      const ownerUser = await findGhlUserByEmail(headers, companyId, ownerEmail);
      if (ownerUser) {
        const ownerRes = await fetch(`${GHL_BASE}/users/${ownerUser.id}`, { headers });
        if (ownerRes.ok) {
          const ownerData = await ownerRes.json();
          ownerScopes = ownerData.scopes || [];
        }
      }
    } catch {}

    if (ownerScopes.length > 0) {
      // Strategy A: PUT con scopes completos del Owner
      const scopePutRes = await fetch(`${GHL_BASE}/users/${user.id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({
          companyId,
          type: forcedType,
          role: forcedRole,
          permissions: mergedPermissions,
          restrictSubAccount: forcedRestrictSubAccount,
          scopes: ownerScopes,
          scopesAssignedToOnly: ownerScopes,
          locationIds,
        }),
      });

      steps.push({
        step: "Estrategia Owner Scopes (PUT scopes completos)",
        status: scopePutRes.ok ? "success" : "warning",
        message: scopePutRes.ok
          ? `PUT exitoso con ${ownerScopes.length} scopes del Owner.`
          : `PUT falló (${scopePutRes.status}).`,
      });

      if (scopePutRes.ok) {
        await delay(2000);
        finalVerification = await verifyState(headers, user.id);
        const transferDetected = hasTransferScope(finalVerification.scopesAssignedToOnly);

        steps.push({
          step: "Verificación Owner Scopes",
          status: finalVerification.active && (finalVerification.scopesAssignedToOnly.length === 0 || transferDetected) ? "success" : "warning",
          message: finalVerification.active
            ? `✅ Activo con ${finalVerification.scopesAssignedToOnly.length} scopes. Transfer: ${transferDetected}`
            : `Bloqueado: ${finalVerification.blockReason}`,
          data: {
            type: finalVerification.type,
            role: finalVerification.role,
            subAccountTransfersEnabled: finalVerification.subAccountTransfersEnabled,
            scopesCount: finalVerification.scopesAssignedToOnly.length,
            transferScopeDetected: transferDetected,
          },
        });

        if (finalVerification.active && (finalVerification.scopesAssignedToOnly.length === 0 || transferDetected)) {
          return new Response(
            JSON.stringify({
              steps,
              effective_state: "active",
              block_reason: null,
              diagnosis: {
                classicPermissionActive: true,
                userIsAgencyAdmin: true,
                restrictSubAccount: false,
                granularScopesCount: finalVerification.scopesAssignedToOnly.length,
                transferScopeDetected: transferDetected,
                summary: "✅ Activado con scopes completos del Owner.",
                automatable: true,
              },
            }),
            { headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }
    } else {
      steps.push({
        step: "Estrategia Owner Scopes",
        status: "warning",
        message: `No se pudieron obtener scopes del Owner (${ownerEmail}).`,
      });
    }

    // === Estrategias fallback clásicas ===
    for (const strategy of strategies) {
      const payload = buildPayload(
        companyId,
        locationIds,
        finalVerification.scopesAssignedToOnly,
        forcedType,
        forcedRole,
        mergedPermissions,
        forcedRestrictSubAccount,
        strategy,
      );

      const updateRes = await fetch(`${GHL_BASE}/users/${user.id}`, {
        method: "PUT",
        headers,
        body: JSON.stringify(payload),
      });

      let updateData: any = null;
      try {
        updateData = await updateRes.json();
      } catch {
        updateData = null;
      }

      if (!updateRes.ok) {
        steps.push({
          step: `Estrategia: ${strategy.label}`,
          status: updateRes.status === 422 ? "error" : "warning",
          message: `PUT rechazado (${updateRes.status}).`,
          data: { error: updateData },
        });
        continue;
      }

      steps.push({
        step: `Estrategia: ${strategy.label}`,
        status: "success",
        message: "PUT aplicado correctamente.",
        data: {
          sentScopesCount: Array.isArray(payload.scopesAssignedToOnly) ? payload.scopesAssignedToOnly.length : "no enviado",
          includeLocationIds: strategy.includeLocationIds,
        },
      });

      await delay(1200);
      finalVerification = await verifyState(headers, user.id);

      const transferScopeDetected = hasTransferScope(finalVerification.scopesAssignedToOnly);

      steps.push({
        step: `Verificación: ${strategy.label}`,
        status: finalVerification.active ? "success" : "warning",
        message: finalVerification.active
          ? "Estado activo por API."
          : `Bloqueado por ${finalVerification.blockReason || "unknown"}.`,
        data: {
          type: finalVerification.type,
          role: finalVerification.role,
          restrictSubAccount: finalVerification.restrictSubAccount,
          subAccountTransfersEnabled: finalVerification.subAccountTransfersEnabled,
          subAccountsEnabled: finalVerification.subAccountsEnabled,
          locationCount: finalVerification.locationCount,
          scopesAssignedToOnly: finalVerification.scopesAssignedToOnly,
          scopesCount: finalVerification.scopesAssignedToOnly.length,
          transferScopeDetected,
        },
      });

      if (finalVerification.active && (finalVerification.scopesAssignedToOnly.length === 0 || transferScopeDetected)) {
        return new Response(
          JSON.stringify({
            steps,
            effective_state: "active",
            block_reason: null,
            diagnosis: {
              classicPermissionActive: finalVerification.subAccountTransfersEnabled,
              userIsAgencyAdmin: finalVerification.type === "agency" && finalVerification.role === "admin",
              restrictSubAccount: finalVerification.restrictSubAccount,
              granularScopesCount: finalVerification.scopesAssignedToOnly.length,
              transferScopeDetected,
              summary: transferScopeDetected
                ? "✅ Usuario activo con scope granular de transferencias detectado."
                : "✅ Usuario activo y sin scopes granulares residuales.",
              automatable: true,
            },
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }

    const transferScopeDetected = hasTransferScope(finalVerification.scopesAssignedToOnly);

    // NUCLEAR STEP: If scopes persist and user is active, try DELETE + CREATE fresh
    if (finalVerification.active && finalVerification.scopesAssignedToOnly.length > 0 && !transferScopeDetected) {
      steps.push({
        step: "Estrategia Nuclear: DELETE + CREATE",
        status: "warning",
        message: "Scopes granulares persisten. Intentando eliminar y recrear usuario limpio...",
      });

      try {
        // Get user info before delete
        const userInfoRes = await fetch(`${GHL_BASE}/users/${user.id}`, { headers });
        const userInfo = userInfoRes.ok ? await userInfoRes.json() : null;
        const firstName = userInfo?.firstName || user?.name?.split(" ")[0] || "User";
        const lastName = userInfo?.lastName || user?.name?.split(" ").slice(1).join(" ") || "";
        const phone = userInfo?.phone;

        // DELETE
        const deleteRes = await fetch(`${GHL_BASE}/users/${user.id}`, { method: "DELETE", headers });
        if (!deleteRes.ok) {
          const deleteBody = await deleteRes.text();
          if (!deleteBody.includes("deleted")) {
            steps.push({ step: "Nuclear: Eliminar", status: "error", message: `DELETE falló (${deleteRes.status}): ${deleteBody.slice(0, 200)}` });
          }
        } else {
          steps.push({ step: "Nuclear: Eliminar", status: "success", message: "Usuario eliminado." });
        }

        await delay(3000);

        // Generate temp password
        const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%&*";
        let tempPass = "";
        for (let i = 0; i < 14; i++) tempPass += chars[Math.floor(Math.random() * chars.length)];

        // CREATE fresh — no scopesAssignedToOnly
        const createPayload: Record<string, any> = {
          companyId,
          firstName,
          lastName,
          email: targetEmail,
          password: tempPass,
          type: forcedType,
          role: forcedRole,
          locationIds,
          permissions: mergedPermissions,
          restrictSubAccount: forcedRestrictSubAccount,
        };
        if (phone) createPayload.phone = phone;

        let createRes = await fetch(`${GHL_BASE}/users/`, { method: "POST", headers, body: JSON.stringify(createPayload) });
        let createBody = "";
        try { createBody = await createRes.text(); } catch {}

        // Handle ghost user
        if (!createRes.ok && createRes.status === 400 && createBody.includes("already exists")) {
          steps.push({ step: "Nuclear: Crear", status: "warning", message: "Usuario fantasma. Esperando 5s..." });
          await delay(5000);
          createRes = await fetch(`${GHL_BASE}/users/`, { method: "POST", headers, body: JSON.stringify(createPayload) });
          try { createBody = await createRes.text(); } catch {}
        }

        if (createRes.ok) {
          let createJson: any = {};
          try { createJson = JSON.parse(createBody); } catch {}
          const newId = createJson?.id || createJson?.userId;
          steps.push({ step: "Nuclear: Crear", status: "success", message: `Usuario recreado: ${newId}` });

          // Harden with PUT
          if (newId) {
            await delay(2000);
            const hardenRes = await fetch(`${GHL_BASE}/users/${newId}`, {
              method: "PUT",
              headers,
              body: JSON.stringify({
                companyId,
                type: forcedType,
                role: forcedRole,
                permissions: mergedPermissions,
                restrictSubAccount: forcedRestrictSubAccount,
                locationIds,
              }),
            });
            steps.push({
              step: "Nuclear: Reforzar permisos",
              status: hardenRes.ok ? "success" : "warning",
              message: hardenRes.ok ? "PUT post-creación exitoso." : `PUT post-creación: ${hardenRes.status}`,
            });

            await delay(2000);
            finalVerification = await verifyState(headers, newId);
            const nuclearTransferDetected = hasTransferScope(finalVerification.scopesAssignedToOnly);
            const nuclearGranularBlocking =
              finalVerification.scopesAssignedToOnly.length > 0 && !nuclearTransferDetected;

            steps.push({
              step: "Nuclear: Verificación final",
              status: finalVerification.active && !nuclearGranularBlocking ? "success" : "warning",
              message: finalVerification.active && !nuclearGranularBlocking
                ? "✅ ACTIVO REAL tras recreación."
                : finalVerification.active
                  ? `⚠️ Activo por API clásica, pero GHL mantiene ${finalVerification.scopesAssignedToOnly.length} scopes granulares sin transferencias.`
                  : `⚠️ Bloqueado: ${finalVerification.blockReason}`,
              data: {
                type: finalVerification.type,
                role: finalVerification.role,
                subAccountTransfersEnabled: finalVerification.subAccountTransfersEnabled,
                scopesAssignedToOnly: finalVerification.scopesAssignedToOnly,
                scopesCount: finalVerification.scopesAssignedToOnly.length,
                transferScopeDetected: nuclearTransferDetected,
                granularRoleBlocking: nuclearGranularBlocking,
                newUserId: newId,
                newPassword: tempPass,
              },
            });

            // Update local profile
            const { data: localProfile } = await supabaseAdmin
              .from("profiles")
              .select("id")
              .eq("email", targetEmail)
              .maybeSingle();
            if (localProfile) {
              await supabaseAdmin
                .from("profiles")
                .update({ ghl_user_id: newId, updated_at: new Date().toISOString() })
                .eq("id", localProfile.id);
            }
          }
        } else {
          steps.push({ step: "Nuclear: Crear", status: "error", message: `CREATE falló (${createRes.status}): ${createBody.slice(0, 300)}` });
        }
      } catch (e: any) {
        steps.push({ step: "Nuclear: Error", status: "error", message: e.message });
      }
    }

    const finalTransferDetected = hasTransferScope(finalVerification.scopesAssignedToOnly);
    const finalGranularBlocking =
      finalVerification.scopesAssignedToOnly.length > 0 && !finalTransferDetected;
    const finalEffectiveState = finalVerification.active && !finalGranularBlocking
      ? "active"
      : "blocked_external";
    const finalBlockReason = finalEffectiveState === "active"
      ? null
      : finalGranularBlocking
        ? "granular_roles_missing_transfer_scope"
        : finalVerification.blockReason || "unknown";

    return new Response(
      JSON.stringify({
        steps,
        effective_state: finalEffectiveState,
        block_reason: finalBlockReason,
        diagnosis: {
          classicPermissionActive: finalVerification.subAccountTransfersEnabled,
          userIsAgencyAdmin: finalVerification.type === "agency" && finalVerification.role === "admin",
          restrictSubAccount: finalVerification.restrictSubAccount,
          granularScopesCount: finalVerification.scopesAssignedToOnly.length,
          transferScopeDetected: finalTransferDetected,
          summary:
            finalEffectiveState === "active"
              ? "✅ Activo real: sin bloqueo granular para transferencias."
              : finalBlockReason === "granular_roles_missing_transfer_scope"
                ? `⚠️ GHL bloquea en UI: persisten ${finalVerification.scopesAssignedToOnly.length} scopes granulares sin internaltools.location-transfer.write.`
                : `⚠️ Bloqueado: ${finalBlockReason}`,
          automatable: finalEffectiveState === "active",
        },
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error: any) {
    if (error.status) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: error.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(
      JSON.stringify({ error: error.message || "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
