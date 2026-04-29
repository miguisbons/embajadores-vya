
CREATE POLICY "Logo admins can view all subaccounts"
ON public.ghl_subaccounts
FOR SELECT
TO authenticated
USING (public.is_logo_admin());
