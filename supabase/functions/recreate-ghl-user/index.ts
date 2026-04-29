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

function generateSecurePassword(): string {
  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const lower = 'abcdefghijklmnopqrstuvwxyz';
  const digits = '0123456789';
  const special = '!@#$%&*';
  const all = upper + lower + digits + special;
  let password = upper[Math.floor(Math.random() * upper.length)] +
                 lower[Math.floor(Math.random() * lower.length)] +
                 digits[Math.floor(Math.random() * digits.length)] +
                 special[Math.floor(Math.random() * special.length)];
  for (let i = 4; i < 14; i++) password += all[Math.floor(Math.random() * all.length)];
  return password.split('').sort(() => Math.random() - 0.5).join('');
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendCredentialsEmail(email: string, password: string, firstName: string): Promise<{ success: boolean; error?: string }> {
  const apiKey = Deno.env.get("GHL_NOTIFICATION_API_KEY");
  if (!apiKey) return { success: false, error: "GHL_NOTIFICATION_API_KEY not configured" };

  const locationId = "iEaUdbdlOcZGjDdNGcq1";
  const loginUrl = "https://revendedores.vackstages.com/auth";

  const searchRes = await fetch(
    `${GHL_BASE}/contacts/search/duplicate?locationId=${locationId}&email=${encodeURIComponent(email)}`,
    { headers: { Authorization: `Bearer ${apiKey}`, Version: "2021-07-28" } }
  );

  let contactId: string | null = null;
  if (searchRes.ok) {
    const searchData = await searchRes.json();
    contactId = searchData?.contact?.id || null;
  }

  if (!contactId) {
    const createRes = await fetch(`${GHL_BASE}/contacts/`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Version: "2021-07-28",
      },
      body: JSON.stringify({ locationId, email, firstName, tags: ["revendedor"] }),
    });
    if (createRes.ok) {
      const createData = await createRes.json();
      contactId = createData?.contact?.id || null;
    }
  }

  if (!contactId) return { success: false, error: "Could not find or create contact" };

  const emailBody = `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
  <h2>¡Hola ${firstName}!</h2>
  <p>Tus credenciales de acceso han sido actualizadas:</p>
  <div style="background: #f5f5f5; padding: 15px; border-radius: 8px; margin: 20px 0;">
    <p><strong>Email:</strong> ${email}</p>
    <p><strong>Contraseña:</strong> ${password}</p>
  </div>
  <p><a href="${loginUrl}" style="display: inline-block; background: #7c3aed; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none;">Iniciar Sesión</a></p>
  <p style="color: #666; font-size: 12px;">Si no solicitaste este cambio, contacta a soporte.</p>
</div>`;

  const sendRes = await fetch(`${GHL_BASE}/conversations/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Version: "2021-07-28",
    },
    body: JSON.stringify({
      type: "Email",
      contactId,
      subject: "Tus nuevas credenciales de acceso - Backstage",
      html: emailBody,
      emailFrom: "Backstage <noreply@revendedores.vackstages.com>",
    }),
  });

  if (!sendRes.ok) {
    const errText = await sendRes.text();
    return { success: false, error: `Email send failed (${sendRes.status}): ${errText.substring(0, 200)}` };
  }

  return { success: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseAdmin = await authenticateOwner(req);

    const { email } = await req.json();
    if (!email) {
      return new Response(JSON.stringify({ error: "Email es requerido" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const steps: StepResult[] = [];
    const override = findUserOverride(email);
    if (override) {
      steps.push({ step: "Override detectado", status: "success", message: `Override activo para ${email}: type=${override.type}, role=${override.role}` });
    }
    const { accessToken, companyId } = await getValidToken(supabaseAdmin);
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Version: "2021-07-28",
    };

    // Step 1: Search user (may or may not exist — handle both cases)
    const searchRes = await fetch(
      `${GHL_BASE}/users/search?companyId=${companyId}&query=${encodeURIComponent(email)}&limit=100`,
      { headers }
    );
    const searchData = await searchRes.json();
    const ghlUser = searchData.users?.find(
      (u: any) => u.email?.toLowerCase() === email.toLowerCase()
    );

    let originalFirstName = "User";
    let originalLastName = "";
    let originalPhone: string | undefined;

    if (ghlUser) {
      originalFirstName = ghlUser.firstName || (ghlUser.name || "").split(" ")[0] || "User";
      originalLastName = ghlUser.lastName || (ghlUser.name || "").split(" ").slice(1).join(" ") || "";
      originalPhone = ghlUser.phone;

      steps.push({
        step: "Buscar usuario",
        status: "success",
        message: `Usuario encontrado: ${ghlUser.name} (${ghlUser.id}). Se eliminará y recreará.`,
      });

      // Delete existing user
      const deleteRes = await fetch(`${GHL_BASE}/users/${ghlUser.id}`, {
        method: "DELETE",
        headers,
      });

      if (!deleteRes.ok) {
        const deleteBody = await deleteRes.text();
        // If GHL says "The user is deleted" — it's already soft-deleted, proceed
        if (deleteBody.includes("The user is deleted") || deleteBody.includes("already deleted")) {
          steps.push({ step: "Eliminar usuario", status: "warning", message: `Usuario ya estaba eliminado en GHL. Continuando con creación.` });
        } else {
          steps.push({ step: "Eliminar usuario", status: "error", message: `No se pudo eliminar (${deleteRes.status}).`, data: { response: deleteBody.substring(0, 500) } });
          return new Response(JSON.stringify({ steps, effective_state: null }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } else {
        steps.push({ step: "Eliminar usuario", status: "success", message: `Usuario ${ghlUser.id} eliminado.` });
      }

      steps.push({ step: "Eliminar usuario", status: "success", message: `Usuario ${ghlUser.id} eliminado.` });
      await delay(3000);
    } else {
      // User doesn't exist — pull name from local profile if available
      steps.push({
        step: "Buscar usuario",
        status: "warning",
        message: `Usuario NO encontrado en GHL. Se creará desde cero.`,
      });

      const { data: localProfile } = await supabaseAdmin
        .from("profiles")
        .select("first_name, last_name, phone")
        .eq("email", email.toLowerCase())
        .maybeSingle();

      if (localProfile) {
        originalFirstName = localProfile.first_name || "User";
        originalLastName = localProfile.last_name || "";
        originalPhone = localProfile.phone || undefined;
        steps.push({ step: "Perfil local", status: "success", message: `Datos del perfil local: ${originalFirstName} ${originalLastName}` });
      }
    }

    // Step 2: Get all locations
    const locsRes = await fetch(`${GHL_BASE}/locations/search?companyId=${companyId}&limit=100`, { headers });
    const locsData = await locsRes.json();
    const locationIds = locsData.locations?.map((l: any) => l.id) || [];

    steps.push({ step: "Obtener ubicaciones", status: locationIds.length > 0 ? "success" : "warning", message: `${locationIds.length} ubicaciones.` });

    // Step 3: Create user with full permissions + template if available
    const templateBundle = await getTemplateUserBundle(accessToken);
    const templatePerms = templateBundle.permissions;
    const newPassword = generateSecurePassword();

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

    const createPayload: any = {
      companyId,
      firstName: originalFirstName,
      lastName: originalLastName,
      email: email.trim(),
      password: newPassword,
      type: override?.type || "agency",
      role: override?.role || "admin",
      locationIds,
      permissions: basePermissions,
      scopes: templateBundle.scopes,
      scopesAssignedToOnly: templateBundle.scopesAssignedToOnly,
      restrictSubAccount: override?.restrictSubAccount ?? false,
    };

    if (originalPhone) createPayload.phone = originalPhone;

    console.log('Creating user with classic permissions');

    let createRes = await fetch(`${GHL_BASE}/users/`, {
      method: "POST",
      headers,
      body: JSON.stringify(createPayload),
    });

    let createBody = await createRes.text();
    let createJson: any;
    try { createJson = JSON.parse(createBody); } catch { createJson = { raw: createBody.substring(0, 1000) }; }

    // Handle "user already exists" — ghost user from previous soft-delete
    if (!createRes.ok && createRes.status === 400 && createBody.includes("already exists")) {
      steps.push({ step: "Crear usuario", status: "warning", message: "Usuario fantasma detectado (eliminado pero aún en sistema). Esperando propagación y reintentando..." });
      await delay(5000);

      // Retry creation after wait
      createRes = await fetch(`${GHL_BASE}/users/`, {
        method: "POST",
        headers,
        body: JSON.stringify(createPayload),
      });
      createBody = await createRes.text();
      try { createJson = JSON.parse(createBody); } catch { createJson = { raw: createBody.substring(0, 1000) }; }

      if (!createRes.ok) {
        steps.push({ step: "Recrear usuario", status: "error", message: `Error al crear tras espera (${createRes.status}). El usuario fantasma persiste en GHL — espera unos minutos e intenta de nuevo.`, data: { error: createJson } });
        return new Response(JSON.stringify({ steps, effective_state: null }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    } else if (!createRes.ok) {
      steps.push({ step: "Recrear usuario", status: "error", message: `Error al crear (${createRes.status}).`, data: { error: createJson } });
      return new Response(JSON.stringify({ steps, effective_state: null }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const newUserId = createJson?.id || createJson?.userId;
    steps.push({ step: "Recrear usuario", status: "success", message: `Usuario recreado: ${newUserId}`, data: { newUserId, type: "agency", role: "admin" } });

    // Step 4: Post-create hardening — reinforce permissions via PUT
    if (newUserId) {
      await delay(2000);

      try {
        const hardenRes = await fetch(`${GHL_BASE}/users/${newUserId}`, {
          method: "PUT",
          headers,
          body: JSON.stringify({
            companyId,
            type: override?.type || "agency",
            role: override?.role || "admin",
            permissions: basePermissions,
            scopes: templateBundle.scopes,
            scopesAssignedToOnly: templateBundle.scopesAssignedToOnly,
            restrictSubAccount: override?.restrictSubAccount ?? false,
            locationIds,
          }),
        });
        steps.push({
          step: "Reforzar permisos post-creación",
          status: hardenRes.ok ? "success" : "warning",
          message: hardenRes.ok ? "PUT de permisos exitoso." : `Error (${hardenRes.status}).`,
        });
      } catch (e: any) {
        steps.push({ step: "Reforzar permisos post-creación", status: "warning", message: `Error: ${e.message}` });
      }
    }

    // Step 5: Double verification
    let effective_state: "active" | "blocked_external" | null = null;
    let block_reason: string | null = null;

    if (newUserId) {
      await delay(2000);

      const verify1 = await fetch(`${GHL_BASE}/users/${newUserId}`, { headers });
      if (verify1.ok) {
        const v1Data = await verify1.json();
        const perms1 = v1Data?.permissions || {};

        steps.push({
          step: "Verificación 1",
          status: perms1.subAccountTransfersEnabled ? "success" : "warning",
          message: perms1.subAccountTransfersEnabled
            ? "✅ subAccountTransfersEnabled = true"
            : "⚠️ subAccountTransfersEnabled no activo en primera lectura.",
          data: {
            type: v1Data.type,
            role: v1Data.role,
            subAccountTransfersEnabled: perms1.subAccountTransfersEnabled,
            restrictSubAccount: v1Data.restrictSubAccount ?? "no presente",
            scopesAssignedToOnly: v1Data.scopesAssignedToOnly ?? "no presente",
            scopesCount: Array.isArray(v1Data.scopesAssignedToOnly) ? v1Data.scopesAssignedToOnly.length : "N/A",
          },
        });

        await delay(3000);
        const verify2 = await fetch(`${GHL_BASE}/users/${newUserId}`, { headers });
        if (verify2.ok) {
          const v2Data = await verify2.json();
          const perms2 = v2Data?.permissions || {};
          const isAgencyAdmin = v2Data.type === "agency" && v2Data.role === "admin";
          const transfersActive = perms2.subAccountTransfersEnabled === true;
          const restrictSub = v2Data.restrictSubAccount === true;
          const scopesAssignedToOnly = Array.isArray(v2Data.scopesAssignedToOnly) ? v2Data.scopesAssignedToOnly : [];
          const transferScopeDetected = scopesAssignedToOnly.includes("internaltools.location-transfer.write");
          const granularRoleBlocking = scopesAssignedToOnly.length > 0 && !transferScopeDetected;

          if (transfersActive && isAgencyAdmin && !restrictSub && !granularRoleBlocking) {
            effective_state = "active";
          } else {
            effective_state = "blocked_external";
            if (granularRoleBlocking) block_reason = "granular_roles_missing_transfer_scope";
            else if (restrictSub) block_reason = "restrict_sub_account";
            else if (!transfersActive) block_reason = "permission_reverted";
            else if (!isAgencyAdmin) block_reason = "not_agency_admin";
            else block_reason = "unknown";
          }

          steps.push({
            step: "Verificación final (doble lectura)",
            status: effective_state === "active" ? "success" : "warning",
            message: effective_state === "active"
              ? "✅ TRANSFERENCIAS ACTIVAS — confirmado tras doble lectura."
              : `⚠️ BLOQUEADO — razón: ${block_reason}`,
            data: {
              effective_state,
              block_reason,
              type: v2Data.type,
              role: v2Data.role,
              subAccountTransfersEnabled: perms2.subAccountTransfersEnabled,
              restrictSubAccount: v2Data.restrictSubAccount ?? "no presente",
              scopesAssignedToOnly,
              scopesCount: scopesAssignedToOnly.length,
              transferScopeDetected,
            },
          });
        }
      }
    }

    // Step 6: Update local profile
    const { data: localProfile } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("email", email.toLowerCase())
      .maybeSingle();

    if (localProfile && newUserId) {
      await supabaseAdmin
        .from("profiles")
        .update({ ghl_user_id: newUserId, updated_at: new Date().toISOString() })
        .eq("id", localProfile.id);
      steps.push({ step: "Actualizar perfil local", status: "success", message: "Perfil local actualizado." });
    }

    // Step 7: Send credentials email
    const emailResult = await sendCredentialsEmail(email.trim(), newPassword, originalFirstName);
    steps.push({
      step: "Enviar credenciales por email",
      status: emailResult.success ? "success" : "warning",
      message: emailResult.success ? "✅ Email enviado." : `⚠️ No se pudo enviar: ${emailResult.error}`,
    });

    return new Response(JSON.stringify({
      steps,
      newPassword,
      effective_state,
      block_reason,
      emailSent: emailResult.success,
    }), {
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
