import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Loader2, RefreshCw, CheckCircle2, XCircle, DollarSign } from 'lucide-react';

type Row = {
  id: string;
  business_name: string;
  ghl_location_id: string;
  saas_enabled: boolean;
  email: string;
  last_attempt?: {
    success: boolean;
    http_status: number | null;
    error_message: string | null;
    response_snippet: string | null;
    created_at: string;
    source: string;
  } | null;
};

export default function SaasDiagnosticPanel() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryingAll, setRetryingAll] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data: subs, error } = await supabase
        .from('ghl_subaccounts')
        .select('id, business_name, ghl_location_id, saas_enabled, email')
        .order('created_at', { ascending: false });
      if (error) throw error;

      const { data: attempts } = await supabase
        .from('saas_activation_attempts')
        .select('ghl_location_id, success, http_status, error_message, response_snippet, created_at, source')
        .order('created_at', { ascending: false });

      const lastByLoc = new Map<string, Row['last_attempt']>();
      (attempts ?? []).forEach((a) => {
        if (!lastByLoc.has(a.ghl_location_id)) lastByLoc.set(a.ghl_location_id, a as any);
      });

      setRows(
        (subs ?? []).map((s) => ({
          ...s,
          last_attempt: lastByLoc.get(s.ghl_location_id) ?? null,
        })),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error cargando diagnóstico');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const retry = async (locationId: string, id: string) => {
    setRetryingId(id);
    try {
      const { data, error } = await supabase.functions.invoke('enable-subaccount-saas', {
        body: { locationId },
      });
      if (error) throw error;
      if (data?.success) {
        toast.success('Refacturación activada');
      } else {
        toast.error(`Falló: ${data?.error ?? 'GHL rechazó la activación'}`);
      }
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error');
    } finally {
      setRetryingId(null);
    }
  };

  const retryAllFailed = async () => {
    const failed = rows.filter((r) => !r.saas_enabled);
    if (!failed.length) {
      toast.info('No hay subcuentas pendientes');
      return;
    }
    setRetryingAll(true);
    let ok = 0;
    let bad = 0;
    for (const r of failed) {
      try {
        const { data } = await supabase.functions.invoke('enable-subaccount-saas', {
          body: { locationId: r.ghl_location_id },
        });
        if (data?.success) ok++;
        else bad++;
      } catch {
        bad++;
      }
    }
    toast.success(`Reintento masivo: ${ok} OK, ${bad} fallaron`);
    setRetryingAll(false);
    await load();
  };

  const failedCount = rows.filter((r) => !r.saas_enabled).length;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <DollarSign className="h-5 w-5" />
          Diagnóstico de Refacturación (SaaS)
        </CardTitle>
        <CardDescription>
          Estado de SaaS Mode por subcuenta. Los revendedores no ven esta información — sólo el owner.
          {failedCount > 0 && (
            <span className="ml-1 font-medium text-amber-600">
              {failedCount} subcuenta(s) sin refacturación.
            </span>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button onClick={load} variant="outline" size="sm" disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Refrescar
          </Button>
          <Button
            onClick={retryAllFailed}
            size="sm"
            disabled={retryingAll || failedCount === 0}
            variant="default"
          >
            {retryingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Reintentar todas las fallidas ({failedCount})
          </Button>
        </div>

        <div className="space-y-2 max-h-[500px] overflow-y-auto">
          {rows.length === 0 && !loading && (
            <p className="text-sm text-muted-foreground">No hay subcuentas registradas.</p>
          )}
          {rows.map((r) => (
            <div
              key={r.id}
              className="flex flex-col gap-2 rounded-md border p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  {r.saas_enabled ? (
                    <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-600 gap-1">
                      <CheckCircle2 className="h-3 w-3" /> Activa
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="border-rose-500/40 bg-rose-500/10 text-rose-600 gap-1">
                      <XCircle className="h-3 w-3" /> Sin SaaS
                    </Badge>
                  )}
                  <span className="font-medium truncate">{r.business_name}</span>
                </div>
                <div className="text-xs text-muted-foreground truncate">
                  {r.email} · location <code>{r.ghl_location_id}</code>
                </div>
                {r.last_attempt && (
                  <div className="text-xs text-muted-foreground">
                    Último intento: {new Date(r.last_attempt.created_at).toLocaleString('es-ES')}
                    {' · '}status {r.last_attempt.http_status ?? '—'}
                    {' · '}fuente {r.last_attempt.source}
                    {r.last_attempt.error_message && (
                      <div className="mt-1 text-rose-600">
                        Error: {r.last_attempt.error_message}
                      </div>
                    )}
                    {r.last_attempt.response_snippet && !r.last_attempt.success && (
                      <div className="mt-1 max-w-full truncate font-mono text-[11px]">
                        Respuesta GHL: {r.last_attempt.response_snippet}
                      </div>
                    )}
                  </div>
                )}
                {!r.last_attempt && (
                  <div className="text-xs text-muted-foreground italic">Sin intentos registrados.</div>
                )}
              </div>
              {!r.saas_enabled && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => retry(r.ghl_location_id, r.id)}
                  disabled={retryingId === r.id}
                >
                  {retryingId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Reintentar'}
                </Button>
              )}
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
