import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import { UserPlus, AlertCircle, Loader2, Users, Building2, Store } from "lucide-react";
import { DashboardLayout } from "@/components/DashboardLayout";
import { useUserRole } from "@/hooks/useUserRole";
import { useAuth } from "@/hooks/useAuth";
import CreateUserDialog from "@/components/CreateUserDialog";
import CreateResellerDialog from "@/components/CreateResellerDialog";
import WebhookSection from "@/components/WebhookSection";
import PlatformUsersList from "@/components/PlatformUsersList";

const UsersPage = () => {
  const { loading: authLoading } = useAuth();
  const [isConnected, setIsConnected] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [resellerDialogOpen, setResellerDialogOpen] = useState(false);
  const { isOwner, loading: roleLoading } = useUserRole();
  const { toast } = useToast();
  const [refreshKey, setRefreshKey] = useState(0);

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
    } catch (error) {
      console.error("Error checking connection:", error);
      setIsConnected(false);
    }
    setCheckingConnection(false);
  };

  const handleUserCreated = () => {
    setDialogOpen(false);
    toast({
      title: "¡Usuario creado!",
      description: "El usuario ha sido creado exitosamente.",
    });
  };

  const handleResellerCreated = () => {
    setResellerDialogOpen(false);
    setRefreshKey((prev) => prev + 1);
    toast({
      title: "¡Embajador creado!",
      description: "El embajador ahora puede gestionar sus propias subcuentas.",
    });
  };

  if (roleLoading || checkingConnection || authLoading) {
    return (
      <DashboardLayout>
        <Card>
          <CardContent className="flex items-center justify-center py-8">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </CardContent>
        </Card>
      </DashboardLayout>
    );
  }

  // Non-owners don't have access to this page
  if (!isOwner) {
    return (
      <DashboardLayout>
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Acceso Restringido</AlertTitle>
          <AlertDescription>
            No tienes permisos para acceder a esta sección.
          </AlertDescription>
        </Alert>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Usuarios</h1>
          <p className="text-muted-foreground">
            Gestiona usuarios de plataforma, embajadores y usuarios GHL
          </p>
        </div>

        {!isConnected ? (
          <Alert variant="destructive" className="border-destructive/50 bg-destructive/10">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Conexión requerida</AlertTitle>
            <AlertDescription>
              Necesitas conectar tu cuenta de Guajira Lab antes de crear usuarios GHL o embajadores.
              Ve a la sección de Conexión para hacerlo.
            </AlertDescription>
          </Alert>
        ) : null}

        <Tabs defaultValue="platform" className="space-y-4">
          <TabsList className="flex h-auto w-full flex-wrap gap-1 p-1 sm:h-10 sm:w-auto sm:flex-nowrap">
            <TabsTrigger value="platform" className="flex-1 gap-2 text-xs sm:flex-none sm:text-sm">
              <Users className="h-4 w-4" />
              <span className="hidden sm:inline">Usuarios Plataforma</span>
              <span className="sm:hidden">Plataforma</span>
            </TabsTrigger>
            <TabsTrigger value="resellers" className="flex-1 gap-2 text-xs sm:flex-none sm:text-sm" disabled={!isConnected}>
              <Store className="h-4 w-4" />
              <span className="hidden sm:inline">Embajadores</span>
              <span className="sm:hidden">Resellers</span>
            </TabsTrigger>
            <TabsTrigger value="ghl" className="flex-1 gap-2 text-xs sm:flex-none sm:text-sm" disabled={!isConnected}>
              <Building2 className="h-4 w-4" />
              <span className="hidden sm:inline">Usuarios GHL</span>
              <span className="sm:hidden">GHL</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="platform">
            <PlatformUsersList key={refreshKey} />
          </TabsContent>

          <TabsContent value="resellers">
            <div className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold sm:text-xl">Embajadores</h2>
                  <p className="text-xs text-muted-foreground sm:text-sm">
                    Los embajadores pueden crear y gestionar subcuentas
                  </p>
                </div>
                <Button size="sm" onClick={() => setResellerDialogOpen(true)} disabled={!isConnected} className="w-full sm:w-auto">
                  <Store className="mr-2 h-4 w-4" />
                  Crear Embajador
                </Button>
              </div>

              <Card>
                <CardHeader className="text-center">
                  <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
                    <Store className="h-8 w-8 text-primary" />
                  </div>
                  <CardTitle>Sistema de Embajadores</CardTitle>
                  <CardDescription>
                    Los embajadores funcionan como mini-agencias dentro de tu plataforma.
                    Pueden crear subcuentas para sus clientes, y tú mantienes el control general.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <Card className="border-2 border-dashed">
                      <CardHeader className="p-4 sm:p-6">
                        <CardTitle className="text-base sm:text-lg">1. Crear Embajador</CardTitle>
                        <CardDescription className="text-xs sm:text-sm">
                          Se crea su cuenta en la plataforma y en GHL.
                        </CardDescription>
                      </CardHeader>
                    </Card>
                    <Card className="border-2 border-dashed">
                      <CardHeader className="p-4 sm:p-6">
                        <CardTitle className="text-base sm:text-lg">2. Gestión Autónoma</CardTitle>
                        <CardDescription className="text-xs sm:text-sm">
                          El embajador crea subcuentas para sus clientes.
                        </CardDescription>
                      </CardHeader>
                    </Card>
                    <Card className="border-2 border-dashed">
                      <CardHeader className="p-4 sm:p-6">
                        <CardTitle className="text-base sm:text-lg">3. Control Total</CardTitle>
                        <CardDescription className="text-xs sm:text-sm">
                          Recibes notificaciones de toda la actividad.
                        </CardDescription>
                      </CardHeader>
                    </Card>
                  </div>
                </CardContent>
              </Card>

              {/* Show resellers list - filter from platform users */}
              <PlatformUsersList key={`resellers-${refreshKey}`} filterRole="reseller" />
            </div>
          </TabsContent>

          <TabsContent value="ghl">
            <div className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold sm:text-xl">Usuarios GoHighLevel</h2>
                  <p className="text-xs text-muted-foreground sm:text-sm">
                    Crea usuarios de agencia o subcuenta
                  </p>
                </div>
                <Button size="sm" onClick={() => setDialogOpen(true)} disabled={!isConnected} className="w-full sm:w-auto">
                  <UserPlus className="mr-2 h-4 w-4" />
                  Crear Usuario GHL
                </Button>
              </div>

              <Card>
                <CardHeader className="text-center">
                  <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
                    <UserPlus className="h-8 w-8 text-primary" />
                  </div>
                  <CardTitle>Crear Usuarios GHL</CardTitle>
                  <CardDescription>
                    Puedes crear usuarios de nivel agencia (con acceso a toda la cuenta) o usuarios de
                    nivel subcuenta (con acceso solo a ubicaciones específicas).
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Card className="border-2 border-dashed">
                      <CardHeader className="p-4 sm:p-6">
                        <CardTitle className="text-base sm:text-lg">Usuario Agency</CardTitle>
                        <CardDescription className="text-xs sm:text-sm">
                          Acceso completo a la agencia.
                        </CardDescription>
                      </CardHeader>
                    </Card>
                    <Card className="border-2 border-dashed">
                      <CardHeader className="p-4 sm:p-6">
                        <CardTitle className="text-base sm:text-lg">Usuario Location</CardTitle>
                        <CardDescription className="text-xs sm:text-sm">
                          Acceso a subcuentas específicas.
                        </CardDescription>
                      </CardHeader>
                    </Card>
                  </div>
                </CardContent>
              </Card>

              {/* Webhook Section */}
              <WebhookSection />
            </div>
          </TabsContent>
        </Tabs>
      </div>

      <CreateUserDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSuccess={handleUserCreated}
      />

      <CreateResellerDialog
        open={resellerDialogOpen}
        onOpenChange={setResellerDialogOpen}
        onSuccess={handleResellerCreated}
      />
    </DashboardLayout>
  );
};

export default UsersPage;
