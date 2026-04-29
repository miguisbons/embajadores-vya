---
name: rebrand-embajadores
description: Marca pública migrada de "revendedor" a "embajador" en toda la UI. Rol técnico interno en BD/edge functions sigue siendo 'reseller' para no romper nada.
type: preference
---
**UI siempre dice "Embajador/Embajadores"** (sidebar, formularios, dialogos, notificaciones, dashboards).

**Rol técnico interno NO cambia**: `app_role = 'reseller'` en BD, `isReseller` en `useUserRole`, edge functions como `create-reseller`, `toggle-reseller-status`, etc. siguen con esos nombres.

**Por qué:** evitar migración masiva de BD/funciones. Solo cambio de etiqueta cara al usuario.

**Cómo aplicar:** cualquier nuevo texto visible debe usar "embajador". Si necesitas verificar el rol en código, sigue usando `isReseller`.
