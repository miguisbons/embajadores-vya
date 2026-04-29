-- Add custom logo columns to ghl_subaccounts
ALTER TABLE public.ghl_subaccounts 
ADD COLUMN custom_logo_url TEXT,
ADD COLUMN custom_logo_height INTEGER DEFAULT 75;