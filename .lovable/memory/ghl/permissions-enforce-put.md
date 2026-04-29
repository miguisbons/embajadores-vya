---
name: ghl-permissions-enforce-put
description: Tras crear end user en GHL via POST, hacer PUT inmediato con bundle completo (permissions + scopes + scopesAssignedToOnly) clonado de la plantilla. Para User Management, los scopes `users/team-management.*` deben existir en `scopes` y también en `scopesAssignedToOnly`.
type: feature
---
**Bug histórico de GHL:** Cuentas con **Granular Team Roles** activado pueden mostrar toggles específicos (especialmente **Gestión de Usuario**) como apagados aunque el PUT responda 200, si el scope existe en `scopes` pero **no** en `scopesAssignedToOnly`.

**Fix obligatorio en cualquier función que cree usuarios GHL:**

1. Obtener bundle completo via `getTemplateUserBundle(accessToken)` (en `_shared/ghl-template-permissions.ts`) — devuelve `{ permissions, scopes, scopesAssignedToOnly }` clonados de `andres.palacio10@gmail.com` (`bAsnn80F3NHhhinExXlU`).
2. Forzar `users/team-management.write` y `users/team-management.readonly` en **ambos** arrays: `scopes` y `scopesAssignedToOnly`.
3. POST `/users/` con los 3 campos.
4. `await sleep(2000)` (consistencia eventual).
5. PUT `/users/{id}` con los 3 campos. Hasta 3 intentos con backoff de 3s.
6. **Fallback automático**: si el PUT falla con 422/400, reintentar inmediatamente con permissions-only (sin scopes).

Esto corrige el caso donde casi todos los permisos aparecen activos, pero **Gestión de Usuario** queda apagado.

**Aplicado en:** `create-subaccount`. **Pendiente replicar** en `create-reseller`, `recreate-ghl-user`, `create-ghl-user` cuando se requiera.
