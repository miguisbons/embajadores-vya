---
name: Branding and identity
description: Vackstages dark theme — deep navy background, emerald + royal blue dual gradient, brand-glow effects.
type: design
---
- Tema: oscuro permanente. Fondo navy ultra oscuro (`--background: 220 60% 5%` ≈ #050B1A).
- Surface/cards: `--card: 215 50% 10%` ≈ #0A1628 con borde sutil `215 40% 22%`.
- Primary: verde esmeralda `--primary: 160 84% 39%` (#10B981).
- Secondary: azul real `--secondary: 217 91% 60%` (#3B82F6).
- Gradient marca: `linear-gradient(135deg, hsl(160 84% 39%), hsl(217 91% 60%))` expuesto vía utilidades `.bg-brand-gradient`, `.bg-brand-gradient-soft`, `.text-brand-gradient`, `.brand-glow`.
- Logo oficial: `src/assets/vackstages-logo.png`. Favicon en `public/favicon.png`.
- Efectos: `wave-gradient` + `wave-overlay` (radial emerald + blue) + `brand-blob` para hero del login.
- Tipografía títulos: tracking-tight + bold. Aplicar `text-brand-gradient` al título "Vackstages".
