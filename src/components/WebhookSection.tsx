import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Copy, Check, Webhook, ExternalLink } from "lucide-react";

const WebhookSection = () => {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  const webhookUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/webhook-form-submission`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopied(true);
      toast({
        title: "¡URL copiada!",
        description: "La URL del webhook ha sido copiada al portapapeles.",
      });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({
        title: "Error",
        description: "No se pudo copiar la URL.",
        variant: "destructive",
      });
    }
  };

  return (
    <Card className="border-primary/20">
      <CardHeader>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
            <Webhook className="h-5 w-5 text-primary" />
          </div>
          <div>
            <CardTitle>Webhook de Formularios</CardTitle>
            <CardDescription>
              URL para automatizar la creación de subcuentas desde formularios externos
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <label className="text-sm font-medium">URL del Webhook (POST)</label>
          <div className="flex gap-2">
            <Input
              value={webhookUrl}
              readOnly
              className="font-mono text-sm"
            />
            <Button
              variant="outline"
              size="icon"
              onClick={handleCopy}
              className="shrink-0"
            >
              {copied ? (
                <Check className="h-4 w-4 text-green-500" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>

        <div className="rounded-lg bg-muted/50 p-4 space-y-3">
          <h4 className="font-medium text-sm">Campos soportados:</h4>
          <div className="grid grid-cols-2 gap-2 text-sm text-muted-foreground">
            <div>
              <code className="text-xs bg-background px-1 py-0.5 rounded">first_name</code> o <code className="text-xs bg-background px-1 py-0.5 rounded">nombre</code>
            </div>
            <div>
              <code className="text-xs bg-background px-1 py-0.5 rounded">last_name</code> o <code className="text-xs bg-background px-1 py-0.5 rounded">apellido</code>
            </div>
            <div>
              <code className="text-xs bg-background px-1 py-0.5 rounded">email</code> <span className="text-destructive">*</span>
            </div>
            <div>
              <code className="text-xs bg-background px-1 py-0.5 rounded">phone</code> o <code className="text-xs bg-background px-1 py-0.5 rounded">telefono</code>
            </div>
            <div>
              <code className="text-xs bg-background px-1 py-0.5 rounded">business_name</code> o <code className="text-xs bg-background px-1 py-0.5 rounded">nombre_de_tu_negocio</code>
            </div>
            <div>
              <code className="text-xs bg-background px-1 py-0.5 rounded">address</code> o <code className="text-xs bg-background px-1 py-0.5 rounded">direccion</code>
            </div>
            <div>
              <code className="text-xs bg-background px-1 py-0.5 rounded">city</code> o <code className="text-xs bg-background px-1 py-0.5 rounded">ciudad</code>
            </div>
            <div>
              <code className="text-xs bg-background px-1 py-0.5 rounded">state</code> o <code className="text-xs bg-background px-1 py-0.5 rounded">estado</code>
            </div>
            <div>
              <code className="text-xs bg-background px-1 py-0.5 rounded">country</code> o <code className="text-xs bg-background px-1 py-0.5 rounded">pais</code>
            </div>
            <div>
              <code className="text-xs bg-background px-1 py-0.5 rounded">postal_code</code> o <code className="text-xs bg-background px-1 py-0.5 rounded">codigo_postal</code>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            <span className="text-destructive">*</span> Campo requerido
          </p>
        </div>

        <div className="rounded-lg border border-dashed p-4 space-y-2">
          <h4 className="font-medium text-sm flex items-center gap-2">
            <ExternalLink className="h-4 w-4" />
            Cómo usar en GHL
          </h4>
          <ol className="text-sm text-muted-foreground space-y-1 list-decimal list-inside">
            <li>Ve al Workflow de tu formulario</li>
            <li>Agrega una acción de <strong>Webhook</strong></li>
            <li>Selecciona método <strong>POST</strong></li>
            <li>Pega la URL del webhook arriba</li>
            <li>Los campos del formulario se enviarán automáticamente</li>
          </ol>
        </div>
      </CardContent>
    </Card>
  );
};

export default WebhookSection;
