CREATE TABLE IF NOT EXISTS public.saas_activation_attempts (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  ghl_location_id text NOT NULL,
  subaccount_id uuid,
  triggered_by uuid,
  source text NOT NULL DEFAULT 'unknown',
  success boolean NOT NULL DEFAULT false,
  http_status integer,
  http_method text,
  ghl_endpoint text,
  error_message text,
  response_snippet text,
  attempt_count integer DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_saas_attempts_location ON public.saas_activation_attempts (ghl_location_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_saas_attempts_created ON public.saas_activation_attempts (created_at DESC);

ALTER TABLE public.saas_activation_attempts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can view saas attempts"
  ON public.saas_activation_attempts
  FOR SELECT
  USING (public.is_owner());