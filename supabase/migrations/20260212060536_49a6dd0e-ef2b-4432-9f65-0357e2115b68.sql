CREATE POLICY "Owners can delete logo requests"
ON public.logo_change_requests
FOR DELETE
USING (is_owner());