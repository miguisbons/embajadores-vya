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
    const url = new URL(req.url)
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state') // This contains the user_id
    
    if (!code) {
      return new Response(
        JSON.stringify({ error: 'Missing authorization code' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const userId = state || null
    console.log('OAuth callback received, state/userId:', userId)

    const clientId = Deno.env.get('GHL_CLIENT_ID')
    const clientSecret = Deno.env.get('GHL_CLIENT_SECRET')
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

    if (!clientId || !clientSecret) {
      console.error('Missing OAuth credentials')
      return new Response(
        JSON.stringify({ error: 'Server configuration error' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey)

    // Validate that user is an owner before storing token
    let finalUserId = userId
    if (finalUserId) {
      const { data: isOwner } = await supabase.rpc('has_role', {
        _user_id: finalUserId,
        _role: 'owner',
      })

      if (!isOwner) {
        console.error('Non-owner user attempted OAuth connection:', finalUserId)
        const appUrl = Deno.env.get('APP_URL') || 'https://id-preview--8ae9da20-b7da-4001-abfc-bb6319343857.lovable.app'
        return new Response(null, {
          status: 302,
          headers: {
            ...corsHeaders,
            'Location': `${appUrl}/dashboard/connection?error=only_owner`,
          },
        })
      }
    }

    // Exchange code for tokens
    const tokenResponse = await fetch('https://services.leadconnectorhq.com/oauth/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json',
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        code: code,
        redirect_uri: `${supabaseUrl}/functions/v1/oauth-callback`,
      }),
    })

    if (!tokenResponse.ok) {
      const errorText = await tokenResponse.text()
      console.error('Token exchange failed:', errorText)
      return new Response(
        JSON.stringify({ error: 'Failed to exchange authorization code' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const tokenData = await tokenResponse.json()
    console.log('Token exchange successful, company_id:', tokenData.companyId)

    const expiresAt = new Date(Date.now() + (tokenData.expires_in * 1000)).toISOString()

    // If no userId from state, get the first owner user from the database as fallback
    if (!finalUserId) {
      console.log('No userId in state, looking for owner user...')
      // Find an owner user specifically
      const { data: ownerRoles } = await supabase
        .from('user_roles')
        .select('user_id')
        .eq('role', 'owner')
        .limit(1)

      if (ownerRoles?.length) {
        finalUserId = ownerRoles[0].user_id
        console.log('Using owner fallback user:', finalUserId)
      } else {
        // Last resort: first user
        const { data: users } = await supabase.auth.admin.listUsers({ perPage: 1 })
        if (users?.users?.length > 0) {
          finalUserId = users.users[0].id
          console.log('Using general fallback user:', finalUserId)
        } else {
          console.error('No users found in database')
          return new Response(
            JSON.stringify({ error: 'No users available to associate token' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          )
        }
      }
    }

    // Delete any existing tokens for this user (old agency) or this company
    await supabase
      .from('ghl_oauth_tokens')
      .delete()
      .or(`user_id.eq.${finalUserId},company_id.eq.${tokenData.companyId}`)

    // Insert fresh token
    const { error: insertError } = await supabase
      .from('ghl_oauth_tokens')
      .insert({
        company_id: tokenData.companyId,
        location_id: tokenData.locationId || null,
        access_token: tokenData.access_token,
        refresh_token: tokenData.refresh_token,
        expires_at: expiresAt,
        user_id: finalUserId,
      })

    if (insertError) {
      console.error('Failed to store tokens:', insertError)
      return new Response(
        JSON.stringify({ error: 'Failed to store tokens' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    // Redirect to success page
    const appUrl = Deno.env.get('APP_URL') || 'https://id-preview--8ae9da20-b7da-4001-abfc-bb6319343857.lovable.app'
    return new Response(null, {
      status: 302,
      headers: {
        ...corsHeaders,
        'Location': `${appUrl}/install-success`,
      },
    })

  } catch (error) {
    console.error('OAuth callback error:', error)
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    )
  }
})
