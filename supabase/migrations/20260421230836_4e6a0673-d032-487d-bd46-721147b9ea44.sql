-- Bucket público para logos de subcuentas (embajadores y owners suben aquí)
INSERT INTO storage.buckets (id, name, public)
VALUES ('subaccount-logos', 'subaccount-logos', true)
ON CONFLICT (id) DO NOTHING;

-- Cualquiera puede LEER (público para que GHL pueda servir el logo)
CREATE POLICY "Logos son públicamente accesibles"
ON storage.objects FOR SELECT
USING (bucket_id = 'subaccount-logos');

-- Usuarios autenticados pueden SUBIR sus propios logos (organizados por user_id en path)
CREATE POLICY "Usuarios autenticados pueden subir logos"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'subaccount-logos'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

-- Usuarios pueden actualizar sus propios logos
CREATE POLICY "Usuarios pueden actualizar sus logos"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id = 'subaccount-logos'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

-- Usuarios pueden borrar sus propios logos
CREATE POLICY "Usuarios pueden borrar sus logos"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'subaccount-logos'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

-- Owners pueden gestionar TODOS los logos
CREATE POLICY "Owners gestionan todos los logos"
ON storage.objects FOR ALL
TO authenticated
USING (bucket_id = 'subaccount-logos' AND public.is_owner())
WITH CHECK (bucket_id = 'subaccount-logos' AND public.is_owner());