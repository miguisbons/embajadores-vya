import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Cache-Control': 'public, max-age=60',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    )

    const { data, error } = await supabase
      .from('ghl_subaccounts')
      .select('ghl_location_id, custom_logo_url, custom_logo_height')
      .not('custom_logo_url', 'is', null)

    if (error) throw error

    const map: Record<string, { url: string; height: number }> = {}
    for (const s of data || []) {
      if (s.custom_logo_url && s.ghl_location_id) {
        map[s.ghl_location_id] = {
          url: s.custom_logo_url,
          height: s.custom_logo_height || 75,
        }
      }
    }

    return new Response(JSON.stringify(map), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (e: any) {
    console.error('get-logos-map error:', e)
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})
