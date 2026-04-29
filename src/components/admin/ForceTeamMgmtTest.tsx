import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";

export default function ForceTeamMgmtTest() {
  const [target, setTarget] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<any>(null);

  const run = async () => {
    if (!target.trim()) {
      toast.error("Ingresa un email o userId");
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const payload: Record<string, string> = {};
      payload[target.includes("@") ? "email" : "userId"] = target.trim();
      const { data, error } = await supabase.functions.invoke("debug-force-team-mgmt", { body: payload });
      if (error) throw error;
      setResult(data);
      toast.success("Test completo");
    } catch (e: any) {
      toast.error(e?.message || "Error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Test: forzar users/team-management vía PUT</CardTitle>
        <CardDescription>
          Envía el bundle completo (incluyendo team-management) a un usuario específico
          y reporta si GHL los persistió o los eliminó silenciosamente.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="t">Email o userId del usuario destino</Label>
          <div className="flex gap-2">
            <Input id="t" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="FGDFFAS@gmail.com" />
            <Button onClick={run} disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Probar"}
            </Button>
          </div>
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
