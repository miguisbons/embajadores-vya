---
name: logo-auto-apply-flow
description: Embajadores suben logo directo a storage 'subaccount-logos', se guarda en ghl_subaccounts.custom_logo_url, lo aplica el JS de marca blanca automáticamente. Sin aprobación.
type: feature
---
**Flujo simplificado de logo (post-rebrand):**

1. Embajador abre "Personalizar Logo" en `UpdateBrandingDialog`.
2. Sube archivo (PNG/JPG/SVG/WebP, máx 2MB) → bucket público `subaccount-logos` (path: `{user_id}/{location_id}-{timestamp}.{ext}`).
3. URL pública se guarda directo en `ghl_subaccounts.custom_logo_url` (UPDATE directo, sin tabla `logo_change_requests`).
4. El JS de marca blanca (`logo-automation-js`) lo recoge la próxima vez que el cliente abra GHL.

**No requiere aprobación del owner.** El sistema antiguo de `logo_change_requests` sigue existiendo para compatibilidad pero el embajador ya no lo usa.

**RLS:** los embajadores pueden UPDATE su propia subcuenta porque ya tienen política `Resellers can update their own subaccounts`.

**Storage policies:** path obligatorio empieza por `auth.uid()` para INSERT/UPDATE/DELETE.
