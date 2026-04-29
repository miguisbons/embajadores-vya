import { useEffect, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { Link2, CheckCircle2, Loader2, AlertTriangle } from "lucide-react";
import { DashboardLayout } from "@/components/DashboardLayout";

const ConnectionPage = () => {
  const { user, loading: authLoading } = useAuth();
  const [isConnected, setIsConnected] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [isOwnerToken, setIsOwnerToken] = useState<boolean | null>(null);
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  useEffect(() => {
    if (searchParams.get("connected") === "true") {
      toast({
        title: "¡Conectado!",
        description: "Conexión establecida exitosamente con tu cuenta.",
      });
      setIsConnected(true);
      navigate("/dashboard/connection", { replace: true });
    }
    if (searchParams.get("error") === "only_owner") {
      toast({
        title: "Error de conexión",
        description: "Solo el owner puede conectar la cuenta OAuth. Los embajadores no necesitan conectar.",
        variant: "destructive",
      });
      navigate("/dashboard/connection", { replace: true });
    }
  }, [searchParams, toast, navigate]);

  useEffect(() => {
    checkConnection();
  }, []);

  const checkConnection = async () => {
    setCheckingConnection(true);
    try {
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/check-connection`
      );
      const data = await response.json();
      setIsConnected(data.connected || false);
      if (data.connected) {
        setIsOwnerToken(data.isOwnerToken ?? null);
      }
    } catch (error) {
      console.error("Error checking connection:", error);
      setIsConnected(false);
    }
    setCheckingConnection(false);
  };

  const handleConnect = async () => {
    if (!user?.id) {
      toast({
        title: "Error",
        description: "Debes iniciar sesión primero",
        variant: "destructive",
      });
      return;
    }

    setConnecting(true);
    try {
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/get-auth-url`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ userId: user.id }),
        }
      );
      const data = await response.json();

      if (data.authUrl) {
        window.location.href = data.authUrl;
      } else {
        toast({
          title: "Error",
          description: data.error || "No se pudo obtener la URL de autorización",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Error getting auth URL:", error);
      toast({
        title: "Error",
        description: "Error al iniciar la conexión",
        variant: "destructive",
      });
    }
    setConnecting(false);
  };

  const needsUpgrade = isConnected && isOwnerToken === false;

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Conexión</h1>
          <p className="text-muted-foreground">
            Conecta tu cuenta para gestionar el dashboard
          </p>
        </div>

        {checkingConnection ? (
          <Card>
            <CardContent className="flex items-center justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </CardContent>
          </Card>
        ) : isConnected ? (
          <>
            <Alert className="border-emerald-500/50 bg-emerald-500/10">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              <AlertTitle className="text-emerald-600">Conectado</AlertTitle>
              <AlertDescription>
                Tu cuenta está conectada y lista para usar.
              </AlertDescription>
            </Alert>

            {needsUpgrade && (
              <Alert className="border-orange-500/50 bg-orange-500/10">
                <AlertTriangle className="h-4 w-4 text-orange-500" />
                <AlertTitle className="text-orange-600">Reconexión recomendada</AlertTitle>
                <AlertDescription>
                  El token OAuth actual pertenece a un embajador, no al owner.
                </AlertDescription>
              </Alert>
            )}

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Reconectar Agency</CardTitle>
                <CardDescription>
                  Si necesitas actualizar los permisos o reconectar con una nueva agency, usa este botón para iniciar el flujo OAuth con los scopes correctos.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  onClick={handleConnect}
                  disabled={connecting}
                  variant="outline"
                  className="border-primary text-primary hover:bg-primary/10"
                >
                  {connecting ? (
                    <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Reconectando...</>
                  ) : (
                    <><Link2 className="mr-2 h-4 w-4" /> Reconectar con GoHighLevel</>
                  )}
                </Button>
              </CardContent>
            </Card>
          </>
        ) : (
          <Card>
            <CardHeader className="text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
                <Link2 className="h-8 w-8 text-primary" />
              </div>
              <CardTitle>Conecta tu cuenta de GoHighLevel</CardTitle>
              <CardDescription>
                Conecta tu cuenta para acceder a todas las funcionalidades del dashboard.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex justify-center">
              <Button
                size="lg"
                onClick={handleConnect}
                disabled={connecting}
                className="min-w-[280px]"
              >
                {connecting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Conectando...
                  </>
                ) : (
                  <>
                    <Link2 className="mr-2 h-4 w-4" />
                    Conecta aquí tu cuenta de GoHighLevel
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        )}

        {isConnected && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Estado de la conexión</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Estado</span>
                <span className="text-sm font-medium text-emerald-600">Activo</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Token de Owner</span>
                <span className={`text-sm font-medium ${isOwnerToken ? "text-emerald-600" : "text-orange-600"}`}>
                  {isOwnerToken === null ? "—" : isOwnerToken ? "Sí ✅" : "No ⚠️"}
                </span>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
};

export default ConnectionPage;
