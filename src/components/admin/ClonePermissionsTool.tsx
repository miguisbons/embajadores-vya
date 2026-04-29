import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

export default function ClonePermissionsTool() {
  const [source, setSource] = useState("");
  const [target, setTarget] = useState("");
  const [loading, setLoading] = useState<"dry" | "apply" | null>(null);
  const [result, setResult] = useState<any>(null);

  const run = async (mode: "dry" | "apply") => {
    if (!source.trim() || !target.trim()) {
      toast.error("Pasa el usuario funcional (source) y el usuario a reparar (target)");
      return;
    }
    setLoading(mode);
    setResult(null);
    try {
      const { data, error } = await supabase.functions.invoke(
        "clone-ghl-user-permissions",
        {
          body: {
            source: source.trim(),
            target: target.trim(),
            dryRun: mode === "dry",
          },
        },
      );
      if (error) throw error;
      setResult(data);
      if (mode === "apply" && data?.success) toast.success("Permisos clonados");
      else if (mode === "apply") toast.warning("PUT ejecutado pero verifica el diff");
      else toast.success("Diff calculado");
    } catch (e: any) {
      toast.error(e?.message || "Error");
    } finally {
      setLoading(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Clonar permisos desde un usuario funcional</CardTitle>
        <CardDescription>
          Toma el bundle exacto (permissions + scopes + scopesAssignedToOnly) de un
          usuario que SÍ tiene los toggles correctos y lo aplica a un usuario roto.
          Usa primero "Diff" para ver qué falta, luego "Aplicar" para reparar.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="src">Source (usuario funcional)</Label>
            <Input
              id="src"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="andres.palacio10@gmail.com"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tgt">Target (usuario a reparar)</Label>
            <Input
              id="tgt"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="usuario.roto@dominio.com"
            />
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => run("dry")} disabled={!!loading}>
            {loading === "dry" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Ver diff"}
          </Button>
          <Button onClick={() => run("apply")} disabled={!!loading}>
            {loading === "apply" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Aplicar (clonar)"}
          </Button>
        </div>
        {result && (
          <pre className="max-h-[600px] overflow-auto rounded-md bg-muted p-4 text-xs">
            {JSON.stringify(result, null, 2)}
          </pre>
        )}
      </CardContent>
    </Card>
  );
}
