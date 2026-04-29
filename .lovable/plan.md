## Objetivo
Dejar de tratar `users/team-management.*` como “imposible” y corregir el flujo para que los usuarios creados por la app queden con los mismos permisos que un usuario funcional creado en HighLevel.

## Qué voy a construir

1. Unificar la lógica de provisión de usuarios GHL en un solo flujo compartido
- Crear un helper único para construir el payload completo de usuario con:
  - `permissions`
  - `scopes`
  - `scopesAssignedToOnly`
  - `type`
  - `role`
  - `locationIds`
  - `restrictSubAccount`
- Ese helper dejará de mezclar estrategias distintas entre funciones.

2. Corregir las rutas que hoy siguen incompletas
- Actualizar estas funciones para que todas usen el bundle completo, no solo `permissions`:
  - `create-reseller`
  - `create-ghl-user`
  - `recreate-ghl-user`
  - `repair-user-permissions`
  - revisar `create-subaccount` para alinearla al mismo helper
- Hoy hay inconsistencia: algunas rutas ya envían scopes, otras todavía no.

3. Preservar el “shape” real del usuario al hacer PUT
- Antes de actualizar un usuario, leer su estado completo en GHL y reutilizar sus valores reales cuando corresponda.
- Corregir la obtención de `locationIds` para no depender de una sola ruta (`roles.locationIds`) si el usuario viene con otra forma.
- Evitar payloads parciales que GHL acepta pero luego normaliza o recorta.

4. Añadir diagnóstico de “usuario bueno vs usuario malo” basado en clon exacto
- Extender la herramienta de Admin Tools para comparar un usuario que sí tiene Team Management contra otro que no, pero con diff más completo.
- No solo revisar scopes: también comparar
  - `type`
  - `role`
  - `locationIds`
  - `restrictSubAccount`
  - `permissions`
  - `scopes`
  - `scopesAssignedToOnly`
- Agregar una acción para “sincronizar desde usuario de referencia funcional”.

5. Implementar reparación masiva para los usuarios ya afectados
- Crear una acción de reparación por lote para reaplicar el flujo unificado a usuarios existentes.
- Esto permitirá corregir los usuarios ya creados con la lógica vieja.

6. Corregir el diagnóstico actual
- Cambiar el mensaje que hoy concluye que el scope “no se puede”.
- La documentación de HighLevel sí lista `users/team-management.write` y `users/team-management.readonly` como valores válidos en `scopes` y `scopesAssignedToOnly` para Update User.
- El problema se tratará como bug de nuestro flujo o diferencia de payload, no como limitación definitiva.

## Resultado esperado
- Los nuevos usuarios creados desde la app saldrán con los mismos permisos granulares que un usuario funcional.
- Los usuarios rotos actuales podrán repararse sin recrearlos manualmente uno por uno.
- El panel de diagnóstico mostrará claramente qué campo real está provocando la diferencia.

## Detalles técnicos

### Hallazgos del código actual
- `create-subaccount` ya intenta usar bundle completo y hardening post-creación.
- `create-reseller` y `create-ghl-user` todavía usan `getTemplateUserPermissions(...)`, o sea solo booleans, sin `scopes` ni `scopesAssignedToOnly`.
- `repair-user-permissions` y `recreate-ghl-user` ya mandan scopes, pero no comparten una capa única de construcción/normalización del payload.
- `debug-force-team-mgmt` hoy da un diagnóstico demasiado agresivo; sirve como test, pero no como conclusión final.

### Estrategia de implementación
```text
shared builder
  -> lee usuario plantilla / referencia funcional
  -> normaliza payload completo
  -> POST create
  -> espera breve
  -> PUT hardening con el mismo payload
  -> GET verify
```

### Archivos a tocar
- `supabase/functions/_shared/ghl-template-permissions.ts`
- `supabase/functions/create-subaccount/index.ts`
- `supabase/functions/create-reseller/index.ts`
- `supabase/functions/create-ghl-user/index.ts`
- `supabase/functions/recreate-ghl-user/index.ts`
- `supabase/functions/repair-user-permissions/index.ts`
- `supabase/functions/debug-force-team-mgmt/index.ts`
- posiblemente `src/components/admin/*` y `src/pages/AdminToolsPage.tsx` para la herramienta de clonación/reparación

## Nota importante
No voy a seguir tratando esto como “GHL no lo permite”. La solución correcta es alinear nuestro flujo con el payload real de un usuario funcional y aplicarlo en todas las rutas de creación/reparación.

Cuando apruebes, implemento todo eso y te dejo además una reparación para los usuarios que ya quedaron mal.