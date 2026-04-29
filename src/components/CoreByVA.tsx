import { cn } from "@/lib/utils";
import vackstagesLogo from "@/assets/vackstages-logo.png";

/**
 * CoreByVA — Wordmark oficial de la marca.
 *
 * "Core" es la palabra protagonista (display, peso fuerte, tracking compacto).
 * "by" es un conector minimalista en uppercase tracking ancho.
 * El "VA" se representa con el isotipo real del logo (no con tipografía),
 * porque el logo ES la V y la A — duplicarlo en texto resta sofisticación.
 *
 * Variantes:
 * - size: escala tipográfica
 * - showLogo: muestra el isotipo VA al lado de "by" (default true).
 *   Si el logo ya aparece en otro lugar de la pantalla, pasar false para
 *   evitar redundancia y mostrar sólo "Core" + "by".
 */

type CoreByVAProps = {
  size?: "sm" | "md" | "lg" | "xl" | "hero";
  showLogo?: boolean;
  className?: string;
};

const SIZE_MAP = {
  sm:   { core: "text-xl",            by: "text-[9px]",  logo: "h-4" },
  md:   { core: "text-3xl",           by: "text-[11px]", logo: "h-6" },
  lg:   { core: "text-5xl",           by: "text-xs",     logo: "h-9" },
  xl:   { core: "text-6xl",           by: "text-sm",     logo: "h-11" },
  hero: { core: "text-7xl sm:text-8xl", by: "text-base",   logo: "h-14 sm:h-16" },
} as const;

export function CoreByVA({ size = "lg", showLogo = true, className }: CoreByVAProps) {
  const s = SIZE_MAP[size];

  return (
    <span className={cn("inline-flex items-center gap-3 leading-none", className)}>
      <span
        className={cn("font-black tracking-tighter text-foreground", s.core)}
        style={{ fontFamily: "'Inter', system-ui, sans-serif", letterSpacing: "-0.05em" }}
      >
        Core
      </span>
      <span
        className={cn(
          "font-medium uppercase tracking-[0.3em] text-muted-foreground/80",
          s.by
        )}
      >
        by
      </span>
      {showLogo && (
        <img
          src={vackstagesLogo}
          alt="VA"
          className={cn("w-auto object-contain", s.logo)}
        />
      )}
    </span>
  );
}

export default CoreByVA;
