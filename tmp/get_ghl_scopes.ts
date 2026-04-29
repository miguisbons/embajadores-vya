import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

async function main() {
  const { data: tokens } = await supabaseAdmin
    .from("ghl_oauth_tokens")
    .select("*")
    .order("updated_at", { ascending: false })
    .limit(1);
    
  if (!tokens || tokens.length === 0) {
    console.log("No OAuth tokens found.");
    return;
  }
  
  const token = tokens[0];
  const accessToken = token.access_token;
  const companyId = token.company_id;
  
  console.log("Access Token ending in:", accessToken.substring(accessToken.length - 10));
  console.log("Company ID:", companyId);
  
  // Search for the owner user
  const headers = {
    "Authorization": `Bearer ${accessToken}`,
    "Version": "2021-07-28",
    "Accept": "application/json"
  };
  
  const res = await fetch(`https://services.leadconnectorhq.com/users/search?companyId=${companyId}&limit=100`, {
    headers
  });
  
  const data = await res.json();
  const users = data.users || [];
  
  console.log(`Found ${users.length} users.`);
  
  for (const user of users) {
    // let's print their permissions intersecting with "user", "staff", "team"
    const perms = user.permissions || {};
    const relevantPerms = Object.keys(perms).filter(k => k.toLowerCase().includes("user") || k.toLowerCase().includes("staff") || k.toLowerCase().includes("team"));
    
    let relevantPermsObj: any = {};
    for (const p of relevantPerms) {
      relevantPermsObj[p] = perms[p];
    }
    
    // scopes
    const scopes = user.scopes || [];
    const relevantScopes = scopes.filter((s: string) => s.toLowerCase().includes("user") || s.toLowerCase().includes("staff") || s.toLowerCase().includes("team"));
    
    const scopesAssoc = user.scopesAssignedToOnly || [];
    const relevantScopesAssoc = scopesAssoc.filter((s: string) => s.toLowerCase().includes("user") || s.toLowerCase().includes("staff") || s.toLowerCase().includes("team"));
    
    console.log(`User: ${user.email} | Type: ${user.type} | Role: ${user.role}`);
    console.log("  Perms:", JSON.stringify(relevantPermsObj));
    console.log("  Scopes (assigned only):", JSON.stringify(relevantScopesAssoc));
    console.log("  Scopes (all):", JSON.stringify(relevantScopes));
    console.log("-----------------------------------------");
  }
}

main().catch(console.error);
