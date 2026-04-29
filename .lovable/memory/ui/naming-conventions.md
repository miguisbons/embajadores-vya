---
name: Naming conventions
description: Public brand is "Core by VA". Domain vackstages.com is technical only. "Backstage" is preserved only as a GHL technical menu link identifier.
type: design
---
- Marca pública visible al usuario: **"Core by VA"** — render mediante el componente `<CoreByVA />` (`src/components/CoreByVA.tsx`).
- Dominio técnico: `vackstages.com` (raíz) y `revendedor.vackstages.com`. Se mantiene como infraestructura, no se renombra.
- "Vackstages" como wordmark visible queda **deprecado**. Si aparece en código nuevo, sustituir por `<CoreByVA />` o por el string "Core by VA" en meta tags.
- "Backstage" (sin V) se conserva ÚNICAMENTE como identificador técnico del Custom Menu Link en GoHighLevel — no es marca visible.
- Edge functions, supabase config, memorias técnicas internas y nombres de tablas/funciones NO se renombran (son identificadores).
