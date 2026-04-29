-- Phase 1b: Create is_reseller() function and reseller RLS policies
-- (Now that 'reseller' enum value is committed, we can use it)

-- Create helper function is_reseller()
CREATE OR REPLACE FUNCTION public.is_reseller()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.has_role(auth.uid(), 'reseller')
$$;

-- Add policy for resellers to manage their own subaccounts
CREATE POLICY "Resellers can view their own subaccounts"
ON public.ghl_subaccounts
FOR SELECT
USING (is_reseller() AND auth.uid() = user_id);

CREATE POLICY "Resellers can insert their own subaccounts"
ON public.ghl_subaccounts
FOR INSERT
WITH CHECK (is_reseller() AND auth.uid() = user_id);

CREATE POLICY "Resellers can update their own subaccounts"
ON public.ghl_subaccounts
FOR UPDATE
USING (is_reseller() AND auth.uid() = user_id);

CREATE POLICY "Resellers can delete their own subaccounts"
ON public.ghl_subaccounts
FOR DELETE
USING (is_reseller() AND auth.uid() = user_id);