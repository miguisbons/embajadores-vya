import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { fullPermissions } from '../_shared/ghl-permissions.ts'
import { getTemplateUserPermissions } from '../_shared/ghl-template-permissions.ts'
import { findUserOverride, applyOverrideToPayload } from '../_shared/user-overrides.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface ToggleRequest {
  resellerId: string;
  action: 'pause' | 'activate';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    const { resellerId, action }: ToggleRequest = await req.json();

    if (!resellerId || !action) {
      return new Response(
        JSON.stringify({ error: 'resellerId and action are required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const isPausing = action === 'pause';

    // 1. Get the reseller's profile
    const { data: reseller, error: resellerError } = await supabaseAdmin
      .from('profiles')
      .select('*, email')
      .eq('id', resellerId)
      .single();

    // Check for user-specific overrides
    const resellerOverride = reseller ? findUserOverride(reseller.email) : null;

    if (resellerError || !reseller) {
      return new Response(
        JSON.stringify({ error: 'Reseller not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. Get the centralized OAuth token
    const { data: tokenData, error: tokenError } = await supabaseAdmin
      .from('ghl_oauth_tokens')
      .select('*')
      .limit(1)
      .maybeSingle();

    if (tokenError || !tokenData) {
      return new Response(
        JSON.stringify({ error: 'OAuth connection not established' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const accessToken = tokenData.access_token;
    const companyId = tokenData.company_id;

    // 3. Get all subaccounts for this reseller
    const { data: subaccounts, error: subaccountsError } = await supabaseAdmin
      .from('ghl_subaccounts')
      .select('*')
      .eq('user_id', reseller.user_id);

    if (subaccountsError) {
      console.error('Error fetching subaccounts:', subaccountsError);
    }

    const results = {
      profileUpdated: false,
      ghlUserUpdated: false,
      subaccountsProcessed: 0,
      subaccountsFailed: 0,
      failedSubaccounts: [] as string[],
      notificationCreated: false,
    };

    // 4. If pausing, store current GHL locationIds before removing them
    if (isPausing && reseller.ghl_user_id) {
      try {
        // Get current GHL user to save their locationIds
        const ghlUserResponse = await fetch(
          `https://services.leadconnectorhq.com/users/${reseller.ghl_user_id}`,
          {
            method: 'GET',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Version': '2021-07-28',
              'Accept': 'application/json',
            },
          }
        );

        if (ghlUserResponse.ok) {
          const ghlUserData = await ghlUserResponse.json();
          const currentLocationIds = ghlUserData.locationIds || [];
          
          // Store the original locationIds
          await supabaseAdmin
            .from('profiles')
            .update({ original_location_ids: currentLocationIds })
            .eq('id', resellerId);
        }
      } catch (error) {
        console.error('Error fetching GHL user for backup:', error);
      }
    }

    // 5. Update GHL user (remove/restore locationIds)
    if (reseller.ghl_user_id && companyId) {
      try {
        let locationIdsToSet: string[] = [];
        
        if (!isPausing && reseller.original_location_ids) {
          // Restoring - use saved locationIds
          locationIdsToSet = reseller.original_location_ids;
        } else if (isPausing) {
          // Pausing - set empty array to remove access
          locationIdsToSet = [];
        }

        // Get dynamic permissions from template user
        const templatePerms = await getTemplateUserPermissions(accessToken)

        let updatePayload: Record<string, unknown> = {
          companyId: companyId,
          type: 'account',
          role: 'admin',
          permissions: templatePerms,
          locationIds: locationIdsToSet,
        };

        if (resellerOverride) {
          console.log(`[OVERRIDE] Applying override for ${reseller.email}: type=${resellerOverride.type}, role=${resellerOverride.role}`)
          const overridden = applyOverrideToPayload(resellerOverride, updatePayload as any)
          updatePayload = { ...updatePayload, ...overridden }
        }

        const ghlUpdateResponse = await fetch(
          `https://services.leadconnectorhq.com/users/${reseller.ghl_user_id}`,
          {
            method: 'PUT',
            headers: {
              'Authorization': `Bearer ${accessToken}`,
              'Version': '2021-07-28',
              'Content-Type': 'application/json',
              'Accept': 'application/json',
            },
            body: JSON.stringify(updatePayload),
          }
        );

        if (ghlUpdateResponse.ok) {
          results.ghlUserUpdated = true;
        } else {
          const errorText = await ghlUpdateResponse.text();
          console.error('GHL user update failed:', errorText);
        }
      } catch (error) {
        console.error('Error updating GHL user:', error);
      }
    }

    // 6. Process all subaccounts
    if (subaccounts && subaccounts.length > 0 && companyId) {
      for (const subaccount of subaccounts) {
        try {
          // Call GHL SaaS API to pause/activate
          const pauseResponse = await fetch(
            `https://services.leadconnectorhq.com/saas-api/public-api/pause/${subaccount.ghl_location_id}`,
            {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Version': '2021-07-28',
                'Content-Type': 'application/json',
                'Accept': 'application/json',
              },
              body: JSON.stringify({
                paused: isPausing,
                companyId: companyId,
              }),
            }
          );

          if (pauseResponse.ok) {
            // Update local database
            await supabaseAdmin
              .from('ghl_subaccounts')
              .update({ status: isPausing ? 'paused' : 'active' })
              .eq('id', subaccount.id);
            
            results.subaccountsProcessed++;
          } else {
            const errorText = await pauseResponse.text();
            console.error(`Failed to ${action} subaccount ${subaccount.ghl_location_id}:`, errorText);
            results.subaccountsFailed++;
            results.failedSubaccounts.push(subaccount.business_name);
          }

          // Small delay to avoid rate limiting
          await new Promise(resolve => setTimeout(resolve, 200));
        } catch (error) {
          console.error(`Error processing subaccount ${subaccount.id}:`, error);
          results.subaccountsFailed++;
          results.failedSubaccounts.push(subaccount.business_name);
        }
      }
    }

    // 7. Update profile status
    const profileUpdateData: Record<string, unknown> = {
      status: isPausing ? 'paused' : 'active',
    };

    // Clear original_location_ids after successful activation
    if (!isPausing) {
      profileUpdateData.original_location_ids = null;
    }

    const { error: profileUpdateError } = await supabaseAdmin
      .from('profiles')
      .update(profileUpdateData)
      .eq('id', resellerId);

    if (!profileUpdateError) {
      results.profileUpdated = true;
    }

    // 8. Create notification for owners
    const notificationMessage = isPausing
      ? `El revendedor ${reseller.first_name} ${reseller.last_name} ha sido pausado. ${results.subaccountsProcessed} subcuentas afectadas.`
      : `El revendedor ${reseller.first_name} ${reseller.last_name} ha sido reactivado. ${results.subaccountsProcessed} subcuentas restauradas.`;

    const { error: notificationError } = await supabaseAdmin
      .from('owner_notifications')
      .insert({
        title: isPausing ? '⏸️ Revendedor Pausado' : '▶️ Revendedor Activado',
        message: notificationMessage,
        type: 'reseller_status_change',
        metadata: {
          reseller_id: resellerId,
          reseller_name: `${reseller.first_name} ${reseller.last_name}`,
          action: action,
          subaccounts_affected: results.subaccountsProcessed,
          subaccounts_failed: results.subaccountsFailed,
        },
      });

    if (!notificationError) {
      results.notificationCreated = true;
    }

    return new Response(
      JSON.stringify({
        success: true,
        action: action,
        results: results,
        message: isPausing
          ? `Revendedor pausado. ${results.subaccountsProcessed} subcuentas pausadas.`
          : `Revendedor activado. ${results.subaccountsProcessed} subcuentas reactivadas.`,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: unknown) {
    console.error('Error in toggle-reseller-status:', error);
    const errorMessage = error instanceof Error ? error.message : 'Internal server error';
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
