ALTER TABLE public.ghl_subaccounts
ADD COLUMN IF NOT EXISTS saas_enabled boolean NOT NULL DEFAULT false;