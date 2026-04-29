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
    const token = tokens[0];

    const headers = {
      Authorization: `Bearer ${token.access_token}`,
      "Content-Type": "application/json",
      Version: "2021-07-28",
    };
    const companyId = token.company_id;

    // Get pulrel4 current user
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("ghl_user_id")
      .eq("email", "pulrel4@gmail.com")
      .maybeSingle();

    if (!profile?.ghl_user_id) throw new Error("No ghl_user_id for pulrel4");

    const res = await fetch(`${GHL_BASE}/users/${profile.ghl_user_id}`, { headers });
    if (!res.ok) throw new Error(`GET user failed: ${res.status}`);
    const userData = await res.json();

    // Filter to relevant fields
    const transferScopes = (userData.scopes || []).filter((s: string) =>
      s.includes("transfer") || s.includes("location") || s.includes("billing") || s.includes("subaccount")
    );

    const ownerSearchRes = await fetch(
      `${GHL_BASE}/users/search?companyId=${companyId}&query=${encodeURIComponent("miniaireacondicionado@gmail.com")}&limit=5`,
      { headers }
    );
    const ownerSearchData = await ownerSearchRes.json();
    const ownerUser = ownerSearchData.users?.find((u: any) => u.email === "miniaireacondicionado@gmail.com");

    let ownerTransferScopes: string[] = [];
    let ownerScopesCount = 0;
    if (ownerUser) {
      const ownerRes = await fetch(`${GHL_BASE}/users/${ownerUser.id}`, { headers });
      if (ownerRes.ok) {
        const ownerData = await ownerRes.json();
        ownerScopesCount = ownerData.scopes?.length || 0;
        ownerTransferScopes = (ownerData.scopes || []).filter((s: string) =>
          s.includes("transfer") || s.includes("location") || s.includes("billing") || s.includes("subaccount")
        );
      }
    }

    return new Response(JSON.stringify({
      target: {
        id: userData.id,
        totalScopes: userData.scopes?.length || 0,
        transferRelatedScopes: transferScopes,
        scopesAssignedToOnly: userData.scopesAssignedToOnly,
        hasTransferInScopes: userData.scopes?.includes("internaltools.location-transfer.write"),
        hasTransferInScopesAssigned: userData.scopesAssignedToOnly?.includes("internaltools.location-transfer.write"),
        permissions_subAccountTransfersEnabled: userData.permissions?.subAccountTransfersEnabled,
        permissions_subAccountsEnabled: userData.permissions?.subAccountsEnabled,
        permissions_locationBillingEnabled: userData.permissions?.locationBillingEnabled,
      },
      owner: {
        totalScopes: ownerScopesCount,
        transferRelatedScopes: ownerTransferScopes,
      },
      scopesDiff: {
        inOwnerNotTarget: ownerTransferScopes.filter((s: string) => !transferScopes.includes(s)),
        inTargetNotOwner: transferScopes.filter((s: string) => !ownerTransferScopes.includes(s)),
      },
    }, null, 2), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
