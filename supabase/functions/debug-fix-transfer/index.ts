import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const GHL_BASE = "https://services.leadconnectorhq.com";

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseAdmin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data: tokens } = await supabaseAdmin
      .from("ghl_oauth_tokens")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1);

    if (!tokens?.length) throw new Error("No tokens");

    let token = tokens[0];
    if (new Date(token.expires_at) <= new Date()) {
      const refreshRes = await fetch(`${GHL_BASE}/oauth/token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: Deno.env.get("GHL_CLIENT_ID")!,
          client_secret: Deno.env.get("GHL_CLIENT_SECRET")!,
          grant_type: "refresh_token",
          refresh_token: token.refresh_token,
        }),
      });
      if (!refreshRes.ok) throw new Error("Token refresh failed");
      const rd = await refreshRes.json();
      await supabaseAdmin.from("ghl_oauth_tokens").update({
        access_token: rd.access_token,
        refresh_token: rd.refresh_token,
        expires_at: new Date(Date.now() + rd.expires_in * 1000).toISOString(),
      }).eq("id", token.id);
      token = { ...token, access_token: rd.access_token };
    }

    const headers = {
      Authorization: `Bearer ${token.access_token}`,
      "Content-Type": "application/json",
      Version: "2021-07-28",
    };
    const companyId = token.company_id;
    const targetEmail = "pulrel4@gmail.com";
    const ownerEmail = "miniaireacondicionado@gmail.com";

    const steps: any[] = [];

    // Find target user
    const searchRes = await fetch(
      `${GHL_BASE}/users/search?companyId=${companyId}&query=${encodeURIComponent(targetEmail)}&limit=10`,
      { headers }
    );
    const searchData = await searchRes.json();
    const targetUser = searchData.users?.find((u: any) => u.email?.toLowerCase() === targetEmail);
    if (!targetUser) throw new Error("Target user not found");

    steps.push({ step: "Found target", userId: targetUser.id });

    // Read owner for reference
    const ownerSearchRes = await fetch(
      `${GHL_BASE}/users/search?companyId=${companyId}&query=${encodeURIComponent(ownerEmail)}&limit=10`,
      { headers }
    );
    const ownerSearchData = await ownerSearchRes.json();
    const ownerUser = ownerSearchData.users?.find((u: any) => u.email?.toLowerCase() === ownerEmail);

    let ownerFullData: any = null;
    if (ownerUser) {
      const ownerRes = await fetch(`${GHL_BASE}/users/${ownerUser.id}`, { headers });
      if (ownerRes.ok) ownerFullData = await ownerRes.json();
    }

    // Key insight: Owner has permissions={} (empty/default) and restrictSubAccount=false
    // Owner has roles.locationIds with just 1 location
    // Let's mirror the owner's exact structure

    // Strategy 1: PUT with owner's exact permissions (empty object — let defaults apply)
    const strategy1Payload: Record<string, any> = {
      companyId,
      type: "agency",
      role: "admin",
      restrictSubAccount: false,
      permissions: ownerFullData?.permissions || {},
    };

    const s1Res = await fetch(`${GHL_BASE}/users/${targetUser.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(strategy1Payload),
    });
    const s1Body = await s1Res.text();
    steps.push({
      step: "Strategy 1: Mirror owner permissions (empty)",
      status: s1Res.status,
      ok: s1Res.ok,
      sent: strategy1Payload,
    });

    await delay(2000);

    // Check state
    const v1Res = await fetch(`${GHL_BASE}/users/${targetUser.id}`, { headers });
    const v1Data = v1Res.ok ? await v1Res.json() : null;
    steps.push({
      step: "Verify after S1",
      permissions: v1Data?.permissions,
      scopesAssignedToOnly: v1Data?.scopesAssignedToOnly,
      restrictSubAccount: v1Data?.restrictSubAccount,
      type: v1Data?.type,
      role: v1Data?.role,
    });

    // Strategy 2: PUT with subAccountTransfersEnabled removed from permissions
    // but with the owner's locationIds pattern (just 1)
    const ownerLocationIds = ownerFullData?.roles?.locationIds || ownerFullData?.locationIds || [];
    const strategy2Payload: Record<string, any> = {
      companyId,
      type: "agency",
      role: "admin",
      restrictSubAccount: false,
      locationIds: ownerLocationIds.length > 0 ? ownerLocationIds : undefined,
    };

    const s2Res = await fetch(`${GHL_BASE}/users/${targetUser.id}`, {
      method: "PUT",
      headers,
      body: JSON.stringify(strategy2Payload),
    });
    steps.push({
      step: "Strategy 2: Use owner locationIds pattern",
      status: s2Res.status,
      ok: s2Res.ok,
    });

    await delay(2000);

    const v2Res = await fetch(`${GHL_BASE}/users/${targetUser.id}`, { headers });
    const v2Data = v2Res.ok ? await v2Res.json() : null;
    steps.push({
      step: "Verify after S2",
      permissions: v2Data?.permissions,
      scopesAssignedToOnly: v2Data?.scopesAssignedToOnly,
      restrictSubAccount: v2Data?.restrictSubAccount,
      scopes_has_transfer: v2Data?.scopes?.includes("internaltools.location-transfer.write"),
    });

    // Strategy 3: DELETE and CREATE mirroring owner exactly (empty permissions, no subAccountTransfersEnabled forced)
    // First get user info
    const userInfo = v2Data || v1Data;
    const firstName = userInfo?.firstName || "Depar";
    const lastName = userInfo?.lastName || "turu";
    const phone = userInfo?.phone;

    // Delete
    const delRes = await fetch(`${GHL_BASE}/users/${targetUser.id}`, { method: "DELETE", headers });
    steps.push({ step: "Delete for fresh create", status: delRes.status });

    await delay(4000);

    // Create WITHOUT forcing subAccountTransfersEnabled — let it inherit from defaults like the owner
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%&*";
    let tempPass = "";
    for (let i = 0; i < 14; i++) tempPass += chars[Math.floor(Math.random() * chars.length)];

    const createPayload: Record<string, any> = {
      companyId,
      firstName,
      lastName,
      email: targetEmail,
      password: tempPass,
      type: "agency",
      role: "admin",
      restrictSubAccount: false,
      // NO permissions object — let GHL assign defaults like the Owner
      // NO locationIds — let GHL assign default like the Owner
    };
    if (phone) createPayload.phone = phone;

    let createRes = await fetch(`${GHL_BASE}/users/`, {
      method: "POST",
      headers,
      body: JSON.stringify(createPayload),
    });
    let createBody = "";
    try { createBody = await createRes.text(); } catch {}

    if (!createRes.ok && createRes.status === 400 && createBody.includes("already exists")) {
      steps.push({ step: "Ghost user, waiting 5s..." });
      await delay(5000);
      createRes = await fetch(`${GHL_BASE}/users/`, {
        method: "POST",
        headers,
        body: JSON.stringify(createPayload),
      });
      try { createBody = await createRes.text(); } catch {}
    }

    let createJson: any = {};
    try { createJson = JSON.parse(createBody); } catch {}
    const newId = createJson?.id || createJson?.userId;

    steps.push({
      step: "Create fresh (no permissions forced)",
      status: createRes.status,
      ok: createRes.ok,
      newId,
    });

    if (newId) {
      await delay(3000);

      // Read the fresh user
      const v3Res = await fetch(`${GHL_BASE}/users/${newId}`, { headers });
      const v3Data = v3Res.ok ? await v3Res.json() : null;

      steps.push({
        step: "Verify fresh user",
        type: v3Data?.type,
        role: v3Data?.role,
        restrictSubAccount: v3Data?.restrictSubAccount,
        permissions: v3Data?.permissions,
        scopesAssignedToOnly: v3Data?.scopesAssignedToOnly,
        scopes_has_transfer: v3Data?.scopes?.includes("internaltools.location-transfer.write"),
        locationIds: v3Data?.locationIds,
        roles_locationIds: v3Data?.roles?.locationIds,
      });

      // Now add all locations via PUT
      const locsRes = await fetch(`${GHL_BASE}/locations/search?companyId=${companyId}&limit=100`, { headers });
      const locsData = await locsRes.json();
      const allLocationIds = locsData.locations?.map((l: any) => l.id) || [];

      const addLocsRes = await fetch(`${GHL_BASE}/users/${newId}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({
          companyId,
          locationIds: allLocationIds,
        }),
      });
      steps.push({
        step: "Add all locations via PUT",
        status: addLocsRes.status,
        ok: addLocsRes.ok,
        locationCount: allLocationIds.length,
      });

      await delay(2000);

      // Final verification
      const v4Res = await fetch(`${GHL_BASE}/users/${newId}`, { headers });
      const v4Data = v4Res.ok ? await v4Res.json() : null;

      steps.push({
        step: "FINAL STATE",
        type: v4Data?.type,
        role: v4Data?.role,
        restrictSubAccount: v4Data?.restrictSubAccount,
        permissions: v4Data?.permissions,
        scopesAssignedToOnly: v4Data?.scopesAssignedToOnly,
        scopes_has_transfer: v4Data?.scopes?.includes("internaltools.location-transfer.write"),
        locationCount: v4Data?.roles?.locationIds?.length || v4Data?.locationIds?.length || 0,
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

    return new Response(JSON.stringify({ steps, newPassword: tempPass }, null, 2), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
