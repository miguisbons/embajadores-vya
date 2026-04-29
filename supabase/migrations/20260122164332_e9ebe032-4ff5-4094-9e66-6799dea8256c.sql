-- Add unique constraint on company_id for upsert operations
ALTER TABLE public.ghl_oauth_tokens ADD CONSTRAINT ghl_oauth_tokens_company_id_key UNIQUE (company_id);