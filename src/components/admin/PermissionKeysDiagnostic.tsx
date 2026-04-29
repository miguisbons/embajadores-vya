import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

export default function PermissionKeysDiagnostic() {
  const [reference, setReference] = useState("");
  const [template, setTemplate] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);

  const run = async () => {
    if (!reference.trim()) {
      toast.error("Ingresa el usuario de referencia");
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const payload: Record<string, string> = {};
      payload[reference.includes("@") ? "referenceEmail" : "referenceUserId"] = reference.trim();
      if (template.trim()) {
        payload[template.includes("@") ? "templateEmail" : "templateUserId"] = template.trim();
      }
      const { data, error } = await supabase.functions.invoke("debug-permission-keys", { body: payload });
      if (error) throw error;
      setResult(data);
      toast.success("Diff generado");
    } catch (e: any) {
      toast.error(e?.message || "Error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Diagnóstico de claves de permisos GHL</CardTitle>
        <CardDescription>
          Compara dos usuarios y devuelve el diff de permissions/scopes/scopesAssignedToOnly.
          Si dejas el template vacío, se usa andres.palacio10@gmail.com por defecto.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="ref">Usuario de referencia (email o userId)</Label>
          <Input
            id="ref"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="usuario_con_toggles_ON@dominio.com"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="tpl">Template a comparar (opcional, default: andres)</Label>
          <Input
            id="tpl"
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            placeholder="usuario_con_toggles_OFF@dominio.com"
          />
        </div>
        <Button onClick={run} disabled={loading} className="w-full">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Comparar"}
        </Button>
        {result && (
          <pre className="max-h-[600px] overflow-auto rounded-md bg-muted p-4 text-xs">
            {JSON.stringify(result, null, 2)}
          </pre>
        )}
      </CardContent>
    </Card>
  );
}
