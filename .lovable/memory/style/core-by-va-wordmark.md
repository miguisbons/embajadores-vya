---
name: Core by VA wordmark
description: Brand wordmark "Core by VA" — Core in display bold, "VA" mirrors the logo (V emerald, A royal blue). Use the <CoreByVA /> component everywhere instead of plain text.
type: design
---
- Marca pública: **"Core by VA"**. "Vackstages" ya no se muestra al usuario; el dominio sigue siendo vackstages.com (técnico).
- Componente oficial: `src/components/CoreByVA.tsx`. Props: `size` (sm | md | lg | xl | hero), `layout` (inline | stacked), `className`.
- Tipografía: "Core" en `font-black` con `letter-spacing: -0.04em` (identidad propia, fuerte y compacta). "by" en uppercase tracking ancho, color muted. "VA" replica el logo: `V` en `text-emerald`, `A` en `text-royal-blue`, ambos `font-black`.
- Usar `<CoreByVA />` siempre que se renderice el nombre de marca en UI. No hardcodear "Vackstages" o "Core by VA" como texto plano salvo en meta tags / strings funcionales.
- Logo `src/assets/vackstages-logo.png` se mantiene (es el isotipo VA). Alt text: "Core by VA".
