-- Add unique constraint to ghl_location_id for upsert to work
ALTER TABLE public.ghl_subaccounts 
ADD CONSTRAINT ghl_subaccounts_ghl_location_id_key UNIQUE (ghl_location_id);