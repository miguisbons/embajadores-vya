import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

import { findUserOverride, getTemplatePermissions } from "../_shared/user-overrides.ts";
import { getTemplateUserBundle } from "../_shared/ghl-template-permissions.ts";

const GHL_BASE = "https://services.leadconnectorhq.com";

interface StepResult {
  step: string;
  status: "success" | "error" | "skipped" | "warning";
  message: string;
  data?: any;
}

async function getValidToken(supabaseAdmin: any): Promise<{ accessToken: string; companyId: string; userId: string }> {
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

  return { accessToken: token.access_token, companyId: token.company_id, userId: token.user_id };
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseAdmin = await authenticateOwner(req);

    const { email } = await req.json();
    if (!email) {
      return new Response(JSON.stringify({ error: "Email is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const steps: StepResult[] = [];
    const override = findUserOverride(email);
    if (override) {
      steps.push({ step: "Override detectado", status: "success", message: `Override activo para ${email}: type=${override.type}, role=${override.role}, restrictSubAccount=${override.restrictSubAccount}` });
    }
    const { accessToken, companyId } = await getValidToken(supabaseAdmin);
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Version: "2021-07-28",
    };

    // Step 1: Find user
    const searchRes = await fetch(
      `${GHL_BASE}/users/search?companyId=${companyId}&query=${encodeURIComponent(email)}&limit=100`,
      { headers }
    );
    const searchData = await searchRes.json();
    const ghlUser = searchData.users?.find(
      (u: any) => u.email?.toLowerCase() === email.toLowerCase()
    );

    if (!ghlUser) {
      steps.push({ step: "Buscar usuario", status: "error", message: `No se encontró usuario con email ${email} en la agencia GHL. Usa "Forzar Permisos" para crearlo.` });
      return new Response(JSON.stringify({ steps, diagnosis: null, effective_state: null }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    steps.push({
      step: "Buscar usuario",
      status: "success",
      message: `Usuario encontrado: ${ghlUser.name} (${ghlUser.id})`,
      data: { userId: ghlUser.id, name: ghlUser.name, type: ghlUser.type, role: ghlUser.role },
    });

    // Step 2: Get user's locations from ghl_subaccounts
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("user_id")
      .eq("email", email.toLowerCase())
      .single();

    let locationIds: string[] = [];
    if (profile) {
      const { data: subaccounts } = await supabaseAdmin
        .from("ghl_subaccounts")
        .select("ghl_location_id")
        .eq("user_id", profile.user_id);
      locationIds = subaccounts?.map((s: any) => s.ghl_location_id) || [];
    }

    // Fallback: if no subaccounts found, get all agency locations
    if (locationIds.length === 0) {
      const locsRes = await fetch(`${GHL_BASE}/locations/search?companyId=${companyId}&limit=100`, { headers });
      const locsData = await locsRes.json();
      locationIds = locsData.locations?.map((l: any) => l.id) || [];
      steps.push({
        step: "Obtener ubicaciones",
        status: "warning",
        message: `No se encontraron subcuentas propias. Fallback: ${locationIds.length} ubicaciones de agencia.`,
      });
    } else {
      steps.push({
        step: "Obtener ubicaciones",
        status: "success",
        message: `${locationIds.length} ubicaciones propias del usuario encontradas.`,
      });
    }

    // Step 3: Update user with full permissions + ALL scopes
    const templateBundle = await getTemplateUserBundle(accessToken);
    const templatePerms = templateBundle.permissions;

    let basePermissions = { ...templatePerms, subAccountTransfersEnabled: true };

    // If override has a templateEmail, clone permissions from that user
    if (override?.templateEmail) {
      const templateResult = await getTemplatePermissions(override.templateEmail, accessToken, companyId);
      if (templateResult) {
        basePermissions = {
          ...templateResult.permissions,
          ...override.extraPermissions,
          subAccountTransfersEnabled: true,
        };
        steps.push({
          step: "Plantilla Owner",
          status: "success",
          message: `Permisos clonados de ${override.templateEmail} (${templateResult.templateUserId}). ${Object.keys(templateResult.permissions).length} keys.`,
          data: {
            templateEmail: override.templateEmail,
            templateUserId: templateResult.templateUserId,
            templateRestrictSubAccount: templateResult.restrictSubAccount,
            permissionKeys: Object.keys(templateResult.permissions),
          },
        });
      } else {
        steps.push({
          step: "Plantilla Owner",
          status: "warning",
          message: `No se pudo leer plantilla de ${override.templateEmail}. Usando permisos estándar.`,
        });
      }
    }

    const payload: Record<string, any> = {
      companyId,
      type: override?.type || "account",
      role: override?.role || "admin",
      locationIds,
      permissions: basePermissions,
      scopes: templateBundle.scopes,
      scopesAssignedToOnly: templateBundle.scopesAssignedToOnly,
      restrictSubAccount: override?.restrictSubAccount ?? false,
    };

    console.log(`Updating user with permissions + ${templateBundle.scopes.length} scopes + ${templateBundle.scopesAssignedToOnly.length} scopesAssignedToOnly`);

    const updateRes = await fetch(`${GHL_BASE}/users/${ghlUser.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(payload),
    });

    let updateJson: any;
    try { updateJson = await updateRes.json(); } catch { updateJson = null; }

    if (updateRes.ok) {
      steps.push({
        step: "Actualizar permisos",
        status: "success",
        message: `PUT exitoso con type:${payload.type}, role:${payload.role}.`,
      });
    } else {
      steps.push({
        step: "Actualizar permisos",
        status: "error",
        message: `Error al actualizar (${updateRes.status}).`,
        data: { error: updateJson },
      });
    }

    // Step 4: Already included restrictSubAccount: false in the main payload above

    // Step 5: Deep verification
    const verifyRes = await fetch(`${GHL_BASE}/users/${ghlUser.id}`, { headers });
    let classicPermissionActive = false;
    let userIsAgencyAdmin = false;
    let rolesData: any = null;
    let scopesAssignedToOnly: string[] = [];
    let transferScopeDetected = false;
    let granularRoleBlocking: boolean | null = null;

    if (verifyRes.ok) {
      const userData = await verifyRes.json();
      const perms = userData?.permissions || {};
      const effectiveType = userData?.type ?? userData?.roles?.type;
      const effectiveRole = userData?.role ?? userData?.roles?.role;

      classicPermissionActive = perms.subAccountTransfersEnabled === true;
      userIsAgencyAdmin = (effectiveType === "agency" || effectiveType === "account") && effectiveRole === "admin";

      rolesData = {
        type: effectiveType,
        role: effectiveRole,
        restrictSubAccount: userData?.restrictSubAccount ?? userData?.roles?.restrictSubAccount,
      };

      scopesAssignedToOnly = Array.isArray(userData?.scopesAssignedToOnly)
        ? userData.scopesAssignedToOnly
        : [];
      transferScopeDetected = scopesAssignedToOnly.includes("internaltools.location-transfer.write");
      granularRoleBlocking = scopesAssignedToOnly.length > 0 && !transferScopeDetected;

      steps.push({
        step: "Verificación profunda",
        status: "success",
        message: "Lectura completa del usuario.",
        data: {
          type: effectiveType,
          role: effectiveRole,
          subAccountTransfersEnabled: perms.subAccountTransfersEnabled,
          subAccountsEnabled: perms.subAccountsEnabled,
          restrictSubAccount: rolesData.restrictSubAccount ?? "no presente",
          locationCount: userData?.locationIds?.length || 0,
          scopesAssignedToOnly,
          scopesCount: scopesAssignedToOnly.length,
          transferScopeDetected,
        },
      });
    } else {
      steps.push({ step: "Verificación profunda", status: "error", message: `No se pudo leer usuario (${verifyRes.status}).` });
    }

    // Step 6: Build effective_state — only count as active if granular transfer scope is not blocking
    const restrictSub = rolesData?.restrictSubAccount === true;

    let effective_state: "active" | "blocked_external";
    let block_reason: string | null = null;

    if (classicPermissionActive && userIsAgencyAdmin && !restrictSub) {
      if (granularRoleBlocking === true) {
        effective_state = "blocked_external";
        block_reason = "granular_roles_missing_transfer_scope";
      } else {
        effective_state = "active";
      }
    } else {
      effective_state = "blocked_external";
      if (restrictSub) block_reason = "restrict_sub_account";
      else if (!classicPermissionActive) block_reason = "classic_permission_failed";
      else if (!userIsAgencyAdmin) block_reason = "not_agency_admin";
      else block_reason = "unknown";
    }

    const diagnosis = {
      classicPermissionActive,
      userIsAgencyAdmin,
      restrictSubAccount: restrictSub,
      granularRoleBlocking,
      scopesAssignedToOnly,
      transferScopeDetected,
      automatable: effective_state === "active",
      summary: effective_state === "active"
        ? "✅ Permisos configurados correctamente. Sub-Account Transfers activo."
        : block_reason === "granular_roles_missing_transfer_scope"
          ? "⚠️ GHL mantiene scopes granulares sin transferencias; en UI seguirá bloqueado."
          : `⚠️ Bloqueo detectado (${block_reason}). Usa "Forzar Permisos" para recrear al usuario, o ajusta manualmente en GHL Dashboard.`,
    };

    steps.push({
      step: "Estado final",
      status: effective_state === "active" ? "success" : "warning",
      message: effective_state === "active"
        ? "✅ TRANSFERENCIAS ACTIVAS — confirmado por API."
        : `⚠️ BLOQUEADO — razón: ${block_reason}`,
      data: { effective_state, block_reason },
    });

    return new Response(JSON.stringify({ steps, diagnosis, effective_state, block_reason }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: any) {
    if (error.status) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: error.status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    return new Response(
      JSON.stringify({ error: error.message || "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
