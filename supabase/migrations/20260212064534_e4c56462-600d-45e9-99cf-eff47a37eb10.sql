
-- Create hotmart_webhook_logs table for tracking webhook events
CREATE TABLE public.hotmart_webhook_logs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  event_type TEXT NOT NULL,
  buyer_email TEXT,
  buyer_name TEXT,
  hotmart_transaction_id TEXT,
  product_name TEXT,
  action_taken TEXT NOT NULL DEFAULT 'ignored',
  location_id TEXT,
  error_details TEXT,
  payload JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.hotmart_webhook_logs ENABLE ROW LEVEL SECURITY;

-- Only owners can read logs
CREATE POLICY "Owners can view hotmart logs"
  ON public.hotmart_webhook_logs
  FOR SELECT
  USING (public.is_owner());
