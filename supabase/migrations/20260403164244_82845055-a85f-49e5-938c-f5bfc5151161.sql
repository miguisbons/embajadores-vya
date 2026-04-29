
CREATE OR REPLACE FUNCTION public.is_logo_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.has_role(auth.uid(), 'logo_admin')
$$;

CREATE POLICY "Logo admins can view all logo requests"
ON public.logo_change_requests
FOR SELECT
TO authenticated
USING (public.is_logo_admin());

CREATE POLICY "Logo admins can update logo requests"
ON public.logo_change_requests
FOR UPDATE
TO authenticated
USING (public.is_logo_admin());
