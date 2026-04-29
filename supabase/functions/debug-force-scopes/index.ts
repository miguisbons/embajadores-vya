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
    const token = tokens[0];
    const companyId = token.company_id;

    const headers = {
      Authorization: `Bearer ${token.access_token}`,
      "Content-Type": "application/json",
      Version: "2021-07-28",
    };

    // Get pulrel4 current user ID
    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("ghl_user_id")
      .eq("email", "pulrel4@gmail.com")
      .maybeSingle();
    if (!profile?.ghl_user_id) throw new Error("No ghl_user_id");
    const userId = profile.ghl_user_id;

    // Read current target scopes
    const readRes = await fetch(`${GHL_BASE}/users/${userId}`, { headers });
    if (!readRes.ok) throw new Error(`Read failed: ${readRes.status}`);
    const userData = await readRes.json();
    const currentScopes: string[] = userData.scopes || [];

    // Read owner scopes
    const ownerSearchRes = await fetch(
      `${GHL_BASE}/users/search?companyId=${companyId}&query=${encodeURIComponent("miniaireacondicionado@gmail.com")}&limit=5`,
      { headers }
    );
    const ownerSearchData = await ownerSearchRes.json();
    const ownerUser = ownerSearchData.users?.find((u: any) => u.email === "miniaireacondicionado@gmail.com");
    let ownerScopes: string[] = [];
    if (ownerUser) {
      const ownerRes = await fetch(`${GHL_BASE}/users/${ownerUser.id}`, { headers });
      if (ownerRes.ok) {
        const ownerData = await ownerRes.json();
        ownerScopes = ownerData.scopes || [];
      }
    }

    const steps: any[] = [];

    // Strategy A: PUT with scopes array containing the owner's full scopes
    const strategyARes = await fetch(`${GHL_BASE}/users/${userId}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        companyId,
        scopes: ownerScopes,
      }),
    });
    let strategyABody = "";
    try { strategyABody = await strategyARes.text(); } catch {}
    steps.push({
      step: "A: PUT with owner scopes array",
      status: strategyARes.status,
      ok: strategyARes.ok,
      response: strategyABody.slice(0, 500),
    });

    if (strategyARes.ok) {
      await delay(2000);
      const vRes = await fetch(`${GHL_BASE}/users/${userId}`, { headers });
      const vData = vRes.ok ? await vRes.json() : null;
      steps.push({
        step: "Verify after A",
        hasTransfer: vData?.scopes?.includes("internaltools.location-transfer.write"),
        totalScopes: vData?.scopes?.length,
        scopesAssignedToOnly: vData?.scopesAssignedToOnly,
      });
    }

    // Strategy B: PUT with scopesAssignedToOnly containing owner's full scopes
    const strategyBRes = await fetch(`${GHL_BASE}/users/${userId}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        companyId,
        scopesAssignedToOnly: ownerScopes,
      }),
    });
    let strategyBBody = "";
    try { strategyBBody = await strategyBRes.text(); } catch {}
    steps.push({
      step: "B: PUT with scopesAssignedToOnly = owner scopes",
      status: strategyBRes.status,
      ok: strategyBRes.ok,
      response: strategyBBody.slice(0, 500),
    });

    if (strategyBRes.ok) {
      await delay(2000);
      const vRes = await fetch(`${GHL_BASE}/users/${userId}`, { headers });
      const vData = vRes.ok ? await vRes.json() : null;
      steps.push({
        step: "Verify after B",
        hasTransfer: vData?.scopes?.includes("internaltools.location-transfer.write"),
        totalScopes: vData?.scopes?.length,
        scopesAssignedToOnly: vData?.scopesAssignedToOnly,
        scopesAssignedCount: vData?.scopesAssignedToOnly?.length,
      });
    }

    // Strategy C: PUT with both scopes AND permissions including subAccountTransfersEnabled
    const strategyC = await fetch(`${GHL_BASE}/users/${userId}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        companyId,
        scopes: ownerScopes,
        scopesAssignedToOnly: ownerScopes,
        permissions: {
          ...userData.permissions,
          subAccountTransfersEnabled: true,
          subAccountsEnabled: true,
          locationBillingEnabled: true,
        },
      }),
    });
    let strategyCBody = "";
    try { strategyCBody = await strategyC.text(); } catch {}
    steps.push({
      step: "C: PUT with scopes + scopesAssignedToOnly + permissions",
      status: strategyC.status,
      ok: strategyC.ok,
      response: strategyCBody.slice(0, 500),
    });

    if (strategyC.ok) {
      await delay(2000);
      const vRes = await fetch(`${GHL_BASE}/users/${userId}`, { headers });
      const vData = vRes.ok ? await vRes.json() : null;
      steps.push({
        step: "Verify after C (FINAL)",
        hasTransfer: vData?.scopes?.includes("internaltools.location-transfer.write"),
        totalScopes: vData?.scopes?.length,
        scopesAssignedToOnly: vData?.scopesAssignedToOnly,
        scopesAssignedCount: vData?.scopesAssignedToOnly?.length,
        permissions_subAccountTransfers: vData?.permissions?.subAccountTransfersEnabled,
      });
    }

    return new Response(JSON.stringify({ steps }, null, 2), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
