import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Loader2, UserPlus, RefreshCw, User, Crown, Store, Pause, Play, RefreshCcw, Trash2 } from "lucide-react";
import CreatePlatformUserDialog from "./CreatePlatformUserDialog";
import ToggleResellerStatusDialog from "./ToggleResellerStatusDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface PlatformUser {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  created_at: string;
  ghl_user_id?: string | null;
  role?: string;
  status?: string;
}

interface PlatformUsersListProps {
  filterRole?: "user" | "reseller" | "owner";
}

const PlatformUsersList = ({ filterRole }: PlatformUsersListProps) => {
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toggleDialogOpen, setToggleDialogOpen] = useState(false);
  const [selectedReseller, setSelectedReseller] = useState<PlatformUser | null>(null);
  const [syncingEmail, setSyncingEmail] = useState<string | null>(null);
  const [deletingUser, setDeletingUser] = useState<PlatformUser | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    fetchUsers();
  }, [filterRole]);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const { data: profiles, error: profilesError } = await supabase
        .from("profiles")
        .select("*")
        .order("created_at", { ascending: false });

      if (profilesError) {
        console.error("Error fetching profiles:", profilesError);
        toast({
          title: "Error",
          description: "Error al cargar usuarios",
          variant: "destructive",
        });
        setLoading(false);
        return;
      }

      const { data: roles, error: rolesError } = await supabase
        .from("user_roles")
        .select("user_id, role");

      if (rolesError) {
        console.error("Error fetching roles:", rolesError);
      }

      let usersWithRoles = profiles.map((profile) => {
        const userRole = roles?.find((r) => r.user_id === profile.user_id);
        return {
          ...profile,
          role: userRole?.role || "user",
        };
      });

      if (filterRole) {
        usersWithRoles = usersWithRoles.filter((u) => u.role === filterRole);
      }

      setUsers(usersWithRoles);
    } catch (error) {
      console.error("Error:", error);
      toast({
        title: "Error",
        description: "Error al cargar usuarios",
        variant: "destructive",
      });
    }
    setLoading(false);
  };

  const handleUserCreated = () => {
    setDialogOpen(false);
    fetchUsers();
    toast({
      title: "¡Usuario creado!",
      description: "El usuario de plataforma ha sido creado exitosamente.",
    });
  };

  const handleToggleStatus = (user: PlatformUser) => {
    setSelectedReseller(user);
    setToggleDialogOpen(true);
  };

  const handleToggleSuccess = () => {
    const wasPaused = selectedReseller?.status === 'paused';
    toast({
      title: wasPaused ? '▶️ Embajador activado' : '⏸️ Embajador pausado',
      description: wasPaused 
        ? `${selectedReseller?.first_name} ${selectedReseller?.last_name} y sus subcuentas han sido reactivados.`
        : `${selectedReseller?.first_name} ${selectedReseller?.last_name} y sus subcuentas han sido pausados.`,
    });
    setSelectedReseller(null);
    fetchUsers();
  };

  const handleDeleteUser = async () => {
    if (!deletingUser) return;
    setDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/delete-platform-user`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({ userId: deletingUser.user_id }),
        }
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Error al eliminar usuario');
      toast({
        title: '🗑️ Usuario eliminado',
        description: `${deletingUser.first_name} ${deletingUser.last_name} ha sido eliminado de la plataforma.`,
      });
      fetchUsers();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error desconocido';
      toast({ title: 'Error al eliminar', description: message, variant: 'destructive' });
    }
    setDeleting(false);
    setDeletingUser(null);
  };

  const handleSyncSubaccounts = async (user: PlatformUser) => {
    setSyncingEmail(user.email);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/sync-reseller-subaccounts`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session?.access_token}`,
          },
          body: JSON.stringify({ resellerEmail: user.email }),
        }
      );
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Error al sincronizar');
      }
      toast({
        title: '✅ Sincronización completada',
        description: `Se importaron ${data.syncedCount} subcuenta(s) nuevas de GHL. Total en GHL: ${data.totalLocationsInGhl}.`,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error desconocido';
      toast({
        title: 'Error al sincronizar',
        description: message,
        variant: 'destructive',
      });
    }
    setSyncingEmail(null);
  };

  const getStatusBadge = (status: string) => {
    if (status === 'paused') {
      return (
        <Badge variant="secondary" className="gap-1 bg-destructive/10 text-destructive">
          <Pause className="h-3 w-3" />
          Pausado
        </Badge>
      );
    }
    return (
      <Badge variant="secondary" className="gap-1 bg-primary/10 text-primary">
        <Play className="h-3 w-3" />
        Activo
      </Badge>
    );
  };

  const getRoleBadge = (role: string) => {
    switch (role) {
      case "owner":
        return (
          <Badge variant="default" className="gap-1">
            <Crown className="h-3 w-3" />
            Owner
          </Badge>
        );
      case "reseller":
        return (
          <Badge variant="secondary" className="gap-1 bg-primary/10 text-primary">
            <Store className="h-3 w-3" />
            Embajador
          </Badge>
        );
      default:
        return <Badge variant="secondary">Usuario</Badge>;
    }
  };

  const getTitle = () => {
    if (filterRole === "reseller") return "Embajadores";
    return "Usuarios de Plataforma";
  };

  const getDescription = () => {
    if (filterRole === "reseller") {
      return "Embajadores que pueden crear subcuentas para sus clientes";
    }
    return "Usuarios que pueden acceder al panel y crear subcuentas";
  };

  const showCreateButton = !filterRole || filterRole === "user";
  const canPauseUsers = filterRole === "reseller";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">{getTitle()}</h2>
          <p className="text-sm text-muted-foreground">{getDescription()}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={fetchUsers} disabled={loading}>
            <RefreshCw
              className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`}
            />
            Actualizar
          </Button>
          {showCreateButton && (
            <Button onClick={() => setDialogOpen(true)}>
              <UserPlus className="mr-2 h-4 w-4" />
              Nuevo Usuario
            </Button>
          )}
        </div>
      </div>

      {users.length > 0 && (
        <Card className="border-dashed">
          <CardContent className="py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-muted-foreground">
                Emails registrados:
              </span>
              {users.map((user) => (
                <Badge key={user.id} variant="outline" className="text-xs">
                  {user.email}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <Card>
          <CardContent className="flex items-center justify-center py-8">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </CardContent>
        </Card>
      ) : users.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-center">
            <User className="mx-auto h-12 w-12 text-muted-foreground" />
            <p className="mt-2 text-muted-foreground">
              {filterRole === "reseller"
                ? "No hay embajadores registrados"
                : "No hay usuarios de plataforma"}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {users.map((user) => (
            <Card key={user.id} className={user.status === 'paused' ? 'opacity-60' : ''}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-lg">
                    {user.first_name} {user.last_name}
                  </CardTitle>
                  <div className="flex items-center gap-2">
                    {canPauseUsers && getStatusBadge(user.status || 'active')}
                    {getRoleBadge(user.role || "user")}
                  </div>
                </div>
                <CardDescription>{user.email}</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="text-sm text-muted-foreground">
                  {user.phone && <p>📞 {user.phone}</p>}
                  {user.ghl_user_id && (
                    <p className="text-xs">GHL: {user.ghl_user_id.slice(0, 8)}...</p>
                  )}
                  <p>
                    Creado:{" "}
                    {new Date(user.created_at).toLocaleDateString("es-ES")}
                  </p>
                </div>

                
                {canPauseUsers && (
                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleSyncSubaccounts(user)}
                      disabled={syncingEmail === user.email}
                      title="Sincronizar subcuentas desde GHL"
                    >
                      {syncingEmail === user.email ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <RefreshCcw className="mr-2 h-4 w-4" />
                      )}
                      Sincronizar
                    </Button>
                    <Button
                      variant={user.status === 'paused' ? 'default' : 'outline'}
                      size="sm"
                      onClick={() => handleToggleStatus(user)}
                    >
                      {user.status === 'paused' ? (
                        <Play className="mr-2 h-4 w-4" />
                      ) : (
                        <Pause className="mr-2 h-4 w-4" />
                      )}
                      {user.status === 'paused' ? 'Activar' : 'Pausar'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDeletingUser(user)}
                      className="text-destructive hover:bg-destructive/10"
                      title="Eliminar embajador"
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Eliminar
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <CreatePlatformUserDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSuccess={handleUserCreated}
      />

      <ToggleResellerStatusDialog
        open={toggleDialogOpen}
        onOpenChange={setToggleDialogOpen}
        reseller={selectedReseller}
        onSuccess={handleToggleSuccess}
      />

      <AlertDialog open={!!deletingUser} onOpenChange={(open) => !open && setDeletingUser(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar usuario?</AlertDialogTitle>
            <AlertDialogDescription>
              Estás a punto de eliminar a <strong>{deletingUser?.first_name} {deletingUser?.last_name}</strong> ({deletingUser?.email}).
              <br /><br />
              Esta acción es <strong>irreversible</strong> y eliminará todos sus datos: subcuentas, tokens OAuth y cuenta de acceso.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteUser}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default PlatformUsersList;
