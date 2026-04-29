import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const GHL_BASE = "https://services.leadconnectorhq.com";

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

    // Search both users
    const ownerEmail = "miniaireacondicionado@gmail.com";
    const targetEmail = "pulrel4@gmail.com";

    const [ownerSearch, targetSearch] = await Promise.all([
      fetch(`${GHL_BASE}/users/search?companyId=${companyId}&query=${encodeURIComponent(ownerEmail)}&limit=10`, { headers }),
      fetch(`${GHL_BASE}/users/search?companyId=${companyId}&query=${encodeURIComponent(targetEmail)}&limit=10`, { headers }),
    ]);

    const ownerData = await ownerSearch.json();
    const targetData = await targetSearch.json();

    const ownerUser = ownerData.users?.find((u: any) => u.email?.toLowerCase() === ownerEmail);
    const targetUser = targetData.users?.find((u: any) => u.email?.toLowerCase() === targetEmail);

    // Get full details for both
    const results: any = { owner: null, target: null };

    if (ownerUser) {
      const res = await fetch(`${GHL_BASE}/users/${ownerUser.id}`, { headers });
      if (res.ok) {
        const d = await res.json();
        results.owner = {
          id: d.id,
          email: d.email,
          type: d.type,
          role: d.role,
          restrictSubAccount: d.restrictSubAccount,
          permissions: {
            subAccountTransfersEnabled: d.permissions?.subAccountTransfersEnabled,
            subAccountsEnabled: d.permissions?.subAccountsEnabled,
            locationBillingEnabled: d.permissions?.locationBillingEnabled,
          },
          scopesAssignedToOnly: d.scopesAssignedToOnly || [],
          scopes: d.scopes || [],
          locationIds: d.locationIds || [],
          locationCount: d.locationIds?.length || 0,
          roles: d.roles,
        };
      }
    }

    if (targetUser) {
      const res = await fetch(`${GHL_BASE}/users/${targetUser.id}`, { headers });
      if (res.ok) {
        const d = await res.json();
        results.target = {
          id: d.id,
          email: d.email,
          type: d.type,
          role: d.role,
          restrictSubAccount: d.restrictSubAccount,
          permissions: {
            subAccountTransfersEnabled: d.permissions?.subAccountTransfersEnabled,
            subAccountsEnabled: d.permissions?.subAccountsEnabled,
            locationBillingEnabled: d.permissions?.locationBillingEnabled,
          },
          scopesAssignedToOnly: d.scopesAssignedToOnly || [],
          scopes: d.scopes || [],
          locationIds: d.locationIds || [],
          locationCount: d.locationIds?.length || 0,
          roles: d.roles,
        };
      }
    }

    // Diff
    const diff: any = {};
    if (results.owner && results.target) {
      diff.type = { owner: results.owner.type, target: results.target.type, match: results.owner.type === results.target.type };
      diff.role = { owner: results.owner.role, target: results.target.role, match: results.owner.role === results.target.role };
      diff.restrictSubAccount = { owner: results.owner.restrictSubAccount, target: results.target.restrictSubAccount, match: results.owner.restrictSubAccount === results.target.restrictSubAccount };
      diff.subAccountTransfersEnabled = {
        owner: results.owner.permissions.subAccountTransfersEnabled,
        target: results.target.permissions.subAccountTransfersEnabled,
        match: results.owner.permissions.subAccountTransfersEnabled === results.target.permissions.subAccountTransfersEnabled,
      };
      diff.scopesAssignedToOnly = {
        owner_count: results.owner.scopesAssignedToOnly.length,
        target_count: results.target.scopesAssignedToOnly.length,
        owner_scopes: results.owner.scopesAssignedToOnly,
        target_scopes: results.target.scopesAssignedToOnly,
        owner_has_transfer: results.owner.scopesAssignedToOnly.includes("internaltools.location-transfer.write"),
        target_has_transfer: results.target.scopesAssignedToOnly.includes("internaltools.location-transfer.write"),
      };
      diff.locationCount = {
        owner: results.owner.locationCount,
        target: results.target.locationCount,
        match: results.owner.locationCount === results.target.locationCount,
      };
    }

    return new Response(JSON.stringify({ results, diff }, null, 2), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
