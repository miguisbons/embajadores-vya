import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Code, Copy, Check, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

const GenerateJsSection = () => {
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [mapInfo, setMapInfo] = useState<{ count: number; at: string } | null>(null);

  // URL pública del endpoint que devuelve el mapa de logos en JSON
  const endpoint = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/get-logos-map`;

  // Snippet ÚNICO. Se pega una sola vez en GHL → Whitelabel → Custom JS.
  // Cada vez que un embajador suba un logo nuevo, GHL lo verá automáticamente
  // sin tener que volver a tocar este script.
  const script = `<script>
(function() {
  var ENDPOINT = '${endpoint}';
  var logoMap = {};
  function getLocId() {
    var m = location.pathname.match(/\\/location\\/([a-zA-Z0-9_-]+)/i);
    return m ? m[1] : null;
  }
  function apply() {
    var id = getLocId();
    if (!id || !logoMap[id]) return;
    var img = document.querySelector('img.agency-logo');
    if (!img) return;
    var cfg = logoMap[id];
    if (img.src !== cfg.url) {
      img.src = cfg.url;
      img.style.cssText = 'height:' + cfg.height + 'px !important;'
        + 'max-height:none !important;width:auto !important;'
        + 'max-width:220px !important;object-fit:contain !important;';
    }
  }
  function load() {
    fetch(ENDPOINT, { cache: 'no-store' })
      .then(function(r) { return r.json(); })
      .then(function(m) { logoMap = m || {}; apply(); })
      .catch(function() {});
  }
  load();
  // Refresca el mapa cada 2 minutos por si se subió un logo nuevo sin recargar GHL
  setInterval(load, 120000);
  new MutationObserver(apply).observe(document.body, {childList:true, subtree:true});
})();
</script>`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(script);
      setCopied(true);
      toast.success('Script copiado');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Error al copiar');
    }
  };

  const handleRefreshMap = async () => {
    setRefreshing(true);
    try {
      const res = await fetch(endpoint, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const count = data && typeof data === 'object' ? Object.keys(data).length : 0;
      setMapInfo({ count, at: new Date().toLocaleTimeString() });
      toast.success(`Mapa actualizado: ${count} logo${count === 1 ? '' : 's'} activo${count === 1 ? '' : 's'}`);
    } catch (err: any) {
      toast.error(`Error al refrescar: ${err.message || 'desconocido'}`);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-lg bg-primary/10 p-2">
              <Code className="h-5 w-5 text-primary" />
            </div>
            <div>
              <CardTitle className="text-lg">Script único de logos para GHL</CardTitle>
              <CardDescription>
                Pégalo UNA vez. Después cada logo nuevo se aplica solo.
              </CardDescription>
            </div>
          </div>
          <Badge variant="secondary">Dinámico</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <Textarea readOnly value={script} className="min-h-[260px] font-mono text-xs" />
        <div className="flex flex-wrap gap-2">
          <Button onClick={handleCopy} className="gap-2">
            {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copied ? 'Copiado' : 'Copiar al portapapeles'}
          </Button>
          <Button onClick={handleRefreshMap} variant="outline" disabled={refreshing} className="gap-2">
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refrescando...' : 'Refrescar mapa ahora'}
          </Button>
        </div>
        {mapInfo && (
          <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-sm text-foreground">
            ✓ <strong>{mapInfo.count}</strong> logo{mapInfo.count === 1 ? '' : 's'} activo{mapInfo.count === 1 ? '' : 's'} en el mapa
            <span className="text-muted-foreground"> · actualizado a las {mapInfo.at}</span>
            <p className="mt-1 text-xs text-muted-foreground">
              Si tu logo recién subido aparece aquí, GHL lo mostrará en máximo 2 minutos (o al recargar la página).
            </p>
          </div>
        )}
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 text-sm space-y-2">
          <p className="font-medium text-foreground">Cómo instalarlo (una sola vez):</p>
          <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
            <li>Ve a GHL → <strong>Agency Settings → Whitelabel</strong></li>
            <li>Sección <strong>Custom JS</strong></li>
            <li>Pega el código y guarda</li>
            <li>Listo. Nunca más tendrás que tocar esto. Cada logo que suba un embajador se aplicará automático en máximo 2 minutos.</li>
          </ol>
        </div>
      </CardContent>
    </Card>
  );
};

export default GenerateJsSection;
