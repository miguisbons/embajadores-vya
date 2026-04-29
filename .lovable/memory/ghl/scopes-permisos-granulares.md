---
name: ghl-scopes-permisos-granulares
description: Scopes reales (no documentados) que GHL exige para activar Reviews AI Agents y GBP Optimization en la UI granular. Identificados vía diff entre template user y usuario de referencia.
type: feature
---
**Problema histórico:** los `permissions` booleanos (`reviewsAiEnabled`, `gbpOptimizationEnabled`, etc.) por sí solos NO encienden el toggle en GHL si la cuenta tiene Granular Team Roles. Hace falta también el scope correspondiente en `scopes`.

**Scopes confirmados (mediante `debug-permission-keys`):**

| Toggle UI | Permission key | Scope requerido |
|---|---|---|
| Gestión de Usuario (Ver/Gestionar) | `usersEnabled`, `userManagementEnabled`, `manageUsersEnabled`, `staffEnabled`, `usersReadOnly:false` | `users/team-management.write`, `users/team-management.readonly` |
| Gestionar Agentes de IA de Reseñas | `reviewsAiEnabled`, `aiAgentsEnabled` | `reputation/reviewsAIAgents.write` |
| Ver y gestionar optimización GBP | `gbpEnabled`, `gbpOptimizationEnabled`, `googleBusinessProfileEnabled` | `reputation/gbp.write` |

Aplicado en `_shared/ghl-template-permissions.ts` → `REQUIRED_SCOPES` y `REQUIRED_USER_PERMS`. Cualquier función que cree usuarios GHL debe usar `getTemplateUserBundle()` y aplicar el bundle vía POST + PUT (ver `permissions-enforce-put`).

**Para descubrir más scopes ocultos:** usar la edge function `debug-permission-keys` (Admin Tools → Diagnóstico de claves de permisos GHL). Activar el toggle deseado a mano en un usuario, comparar contra el template y leer `diff.scopesOnlyInReference`.
