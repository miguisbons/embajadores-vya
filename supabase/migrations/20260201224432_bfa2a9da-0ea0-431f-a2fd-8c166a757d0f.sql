-- Create logo_change_requests table
CREATE TABLE public.logo_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subaccount_id uuid REFERENCES public.ghl_subaccounts(id) ON DELETE CASCADE NOT NULL,
  requested_by uuid NOT NULL,
  requested_logo_url text NOT NULL,
  requested_logo_height integer DEFAULT 75,
  status text DEFAULT 'pending' NOT NULL,
  ghl_location_id text NOT NULL,
  subaccount_name text NOT NULL,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  rejection_reason text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Enable RLS
ALTER TABLE public.logo_change_requests ENABLE ROW LEVEL SECURITY;

-- Owners can view all requests
CREATE POLICY "Owners can view all logo requests"
ON public.logo_change_requests
FOR SELECT
USING (is_owner());

-- Owners can update requests (approve/reject)
CREATE POLICY "Owners can update logo requests"
ON public.logo_change_requests
FOR UPDATE
USING (is_owner());

-- Resellers can view their own requests
CREATE POLICY "Resellers can view their own logo requests"
ON public.logo_change_requests
FOR SELECT
USING (is_reseller() AND auth.uid() = requested_by);

-- Resellers can create their own requests
CREATE POLICY "Resellers can create logo requests"
ON public.logo_change_requests
FOR INSERT
WITH CHECK (is_reseller() AND auth.uid() = requested_by);

-- Users can view their own requests
CREATE POLICY "Users can view their own logo requests"
ON public.logo_change_requests
FOR SELECT
USING (auth.uid() = requested_by);

-- Users can create their own requests
CREATE POLICY "Users can create logo requests"
ON public.logo_change_requests
FOR INSERT
WITH CHECK (auth.uid() = requested_by);

-- Trigger for updated_at
CREATE TRIGGER update_logo_change_requests_updated_at
BEFORE UPDATE ON public.logo_change_requests
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();