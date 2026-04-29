import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    const { data: tokenData } = await supabase.from('ghl_oauth_tokens').select('*').limit(1).single()
    if (!tokenData) {
      return new Response(JSON.stringify({ error: 'No token' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    const accessToken = tokenData.access_token
    const companyId = tokenData.company_id

    // Get ALL users in the new agency
    const allUsers: any[] = []
    let query = ''
    // Search with empty query to get all
    const res = await fetch(
      `https://services.leadconnectorhq.com/users/search?companyId=${companyId}&limit=100`,
      { headers: { 'Authorization': `Bearer ${accessToken}`, 'Version': '2021-07-28' } }
    )
    if (res.ok) {
      const data = await res.json()
      allUsers.push(...(data.users || []))
    }

    // Get all reseller emails from DB
    const { data: resellerRoles } = await supabase.from('user_roles').select('user_id').eq('role', 'reseller')
    const resellerIds = (resellerRoles || []).map(r => r.user_id)
    const { data: profiles } = await supabase.from('profiles').select('email, user_id, first_name, last_name').in('user_id', resellerIds)

    // Match
    const ghlEmails = new Set(allUsers.map(u => u.email?.toLowerCase()))
    const dbEmails = (profiles || []).map(p => p.email.toLowerCase())
    
    const matched = dbEmails.filter(e => ghlEmails.has(e))
    const unmatched = dbEmails.filter(e => !ghlEmails.has(e))

    return new Response(JSON.stringify({
      ghlUsersInNewAgency: allUsers.length,
      ghlUserEmails: allUsers.map(u => ({ email: u.email, id: u.id, name: u.name })),
      dbResellers: dbEmails.length,
      matched: matched.length,
      matchedEmails: matched,
      unmatched: unmatched.length,
      unmatchedSample: unmatched.slice(0, 20),
    }, null, 2), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
})
