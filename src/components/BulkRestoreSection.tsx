import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, RefreshCw, Play, CheckCircle, XCircle, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";

interface LogEntry {
  email: string;
  action: string;
  ghlUserId?: string;
  locationCount?: number;
  error?: string;
}

interface PreviewData {
  totalResellers: number;
  totalSubaccounts: number;
  resellers: { email: string; name: string; currentGhlId: string | null; subaccountCount: number }[];
}

export default function BulkRestoreSection() {
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<PreviewData | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ processed: 0, total: 0, created: 0, reused: 0, updated: 0, errors: 0 });
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [done, setDone] = useState(false);

  const handlePreview = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("bulk-restore", {
        body: { mode: "preview" },
      });
      if (error) throw error;
      setPreview(data);
    } catch (err: any) {
      toast.error(err.message || "Error al obtener vista previa");
    } finally {
      setLoading(false);
    }
  };

  const handleExecute = async () => {
    if (!preview) return;
    setRunning(true);
    setDone(false);
    setLogs([]);
    const batchSize = 5;
    let offset = 0;
    let totalCreated = 0, totalReused = 0, totalUpdated = 0, totalErrors = 0;

    try {
      while (true) {
        const { data, error } = await supabase.functions.invoke("bulk-restore", {
          body: { mode: "execute", batchSize, offset },
        });
        if (error) throw error;

        totalCreated += data.results.created;
        totalReused += data.results.reused;
        totalUpdated += data.results.updated;
        totalErrors += data.results.errors;

        const processed = Math.min(offset + batchSize, preview.totalResellers);
        setProgress({
          processed,
          total: preview.totalResellers,
          created: totalCreated,
          reused: totalReused,
          updated: totalUpdated,
          errors: totalErrors,
        });
        setLogs(prev => [...prev, ...data.log]);

        if (!data.hasMore) break;
        offset = data.nextOffset;
      }

      setDone(true);
      toast.success(`Restauración completada: ${totalCreated} creados, ${totalReused} reutilizados, ${totalErrors} errores`);
    } catch (err: any) {
      toast.error(err.message || "Error durante la restauración");
    } finally {
      setRunning(false);
    }
  };

  const progressPercent = progress.total > 0 ? Math.round((progress.processed / progress.total) * 100) : 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <RotateCcw className="h-5 w-5" />
          Restauración Masiva de Embajadores
        </CardTitle>
        <CardDescription>
          Recrea todos los usuarios embajadores en la nueva agency de GHL y les asigna sus subcuentas.
          Todos se crean como <strong>account / admin</strong>. Primero conecta la nueva agency desde Conexión.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Step 1: Preview */}
        {!preview && (
          <Button onClick={handlePreview} disabled={loading}>
            {loading ? <><Loader2 className="h-4 w-4 animate-spin" /> Cargando...</> : <><RefreshCw className="h-4 w-4" /> Ver Vista Previa</>}
          </Button>
        )}

        {preview && !running && !done && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-md border p-4 text-center">
                <p className="text-2xl font-bold">{preview.totalResellers}</p>
                <p className="text-sm text-muted-foreground">Embajadores</p>
              </div>
              <div className="rounded-md border p-4 text-center">
                <p className="text-2xl font-bold">{preview.totalSubaccounts}</p>
                <p className="text-sm text-muted-foreground">Subcuentas</p>
              </div>
            </div>

            <ScrollArea className="h-48 rounded-md border p-3">
              <div className="space-y-1 text-sm">
                {preview.resellers.map((r, i) => (
                  <div key={i} className="flex justify-between items-center py-1 border-b last:border-0">
                    <span>{r.name} ({r.email})</span>
                    <Badge variant="outline">{r.subaccountCount} subs</Badge>
                  </div>
                ))}
              </div>
            </ScrollArea>

            <div className="flex gap-2">
              <Button onClick={handleExecute} variant="default">
                <Play className="h-4 w-4" /> Iniciar Restauración
              </Button>
              <Button onClick={() => setPreview(null)} variant="outline">
                Cancelar
              </Button>
            </div>
          </div>
        )}

        {/* Progress */}
        {(running || done) && (
          <div className="space-y-4">
            <Progress value={progressPercent} className="h-3" />
            <p className="text-sm text-center text-muted-foreground">
              {progress.processed} / {progress.total} embajadores ({progressPercent}%)
            </p>

            <div className="grid grid-cols-4 gap-2 text-center text-sm">
              <div className="rounded border p-2">
                <p className="font-bold text-green-600">{progress.created}</p>
                <p className="text-muted-foreground">Creados</p>
              </div>
              <div className="rounded border p-2">
                <p className="font-bold text-blue-600">{progress.reused}</p>
                <p className="text-muted-foreground">Reutilizados</p>
              </div>
              <div className="rounded border p-2">
                <p className="font-bold text-orange-600">{progress.updated}</p>
                <p className="text-muted-foreground">Actualizados</p>
              </div>
              <div className="rounded border p-2">
                <p className="font-bold text-red-600">{progress.errors}</p>
                <p className="text-muted-foreground">Errores</p>
              </div>
            </div>

            {/* Log */}
            <ScrollArea className="h-64 rounded-md border p-3">
              <div className="space-y-1 text-xs font-mono">
                {logs.map((entry, i) => (
                  <div key={i} className="flex items-start gap-2 py-1 border-b last:border-0">
                    {entry.action.includes("failed") || entry.action === "error" ? (
                      <XCircle className="h-3 w-3 text-red-500 mt-0.5 shrink-0" />
                    ) : (
                      <CheckCircle className="h-3 w-3 text-green-500 mt-0.5 shrink-0" />
                    )}
                    <span>
                      <strong>{entry.email}</strong>: {entry.action}
                      {entry.locationCount !== undefined && ` (${entry.locationCount} locations)`}
                      {entry.error && <span className="text-red-500"> — {entry.error}</span>}
                    </span>
                  </div>
                ))}
                {running && <div className="flex items-center gap-2 py-1"><Loader2 className="h-3 w-3 animate-spin" /> Procesando...</div>}
              </div>
            </ScrollArea>

            {done && (
              <Button onClick={() => { setDone(false); setPreview(null); setLogs([]); setProgress({ processed: 0, total: 0, created: 0, reused: 0, updated: 0, errors: 0 }); }} variant="outline">
                <RotateCcw className="h-4 w-4" /> Ejecutar de nuevo
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
