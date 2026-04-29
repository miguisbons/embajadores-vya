import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Building2, User, MapPin, Search, CheckCircle2, XCircle } from "lucide-react";

interface CreateResellerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

interface GhlUserLocation {
  id: string;
  name: string;
  email?: string;
  phone?: string;
}

interface GhlUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  locationIds: string[];
  locations: GhlUserLocation[];
}

const CreateResellerDialog = ({
  open,
  onOpenChange,
  onSuccess,
}: CreateResellerDialogProps) => {
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    password: "",
    businessName: "",
  });
  
  // State for existing user mode
  const [searchEmail, setSearchEmail] = useState("");
  const [searchedUser, setSearchedUser] = useState<GhlUser | null>(null);
  const [searchStatus, setSearchStatus] = useState<"idle" | "searching" | "found" | "not-found" | "error">("idle");
  const [searchError, setSearchError] = useState("");
  
  const { toast } = useToast();

  const resetDialog = () => {
    setMode("new");
    setSearchEmail("");
    setSearchedUser(null);
    setSearchStatus("idle");
    setSearchError("");
    setFormData({
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      password: "",
      businessName: "",
    });
  };

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      resetDialog();
    }
    onOpenChange(newOpen);
  };

  const handleSearch = async () => {
    if (!searchEmail.trim()) return;

    setSearchStatus("searching");
    setSearchedUser(null);
    setSearchError("");

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setSearchStatus("error");
        setSearchError("Sesión no válida");
        return;
      }

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/fetch-ghl-agency-users`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ email: searchEmail.trim() }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setSearchStatus("error");
        setSearchError(data.error || "Error al buscar usuario");
        return;
      }

      if (data.found && data.user) {
        setSearchedUser(data.user);
        setSearchStatus("found");
        // Auto-fill form data
        setFormData(prev => ({
          ...prev,
          firstName: data.user.firstName,
          lastName: data.user.lastName,
          email: data.user.email,
          phone: data.user.phone || "",
        }));
      } else {
        setSearchStatus("not-found");
      }
    } catch (error) {
      console.error("Error searching GHL user:", error);
      setSearchStatus("error");
      setSearchError("Error de conexión");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({
          title: "Error",
          description: "Debes iniciar sesión",
          variant: "destructive",
        });
        setLoading(false);
        return;
      }

      // Build request body based on mode
      const requestBody = mode === "existing" && searchedUser
        ? {
            firstName: formData.firstName,
            lastName: formData.lastName,
            email: formData.email,
            phone: formData.phone || undefined,
            password: formData.password,
            mode: "existing" as const,
            ghlUserId: searchedUser.id,
            ghlLocationIds: searchedUser.locationIds,
          }
        : {
            firstName: formData.firstName,
            lastName: formData.lastName,
            email: formData.email,
            phone: formData.phone || undefined,
            password: formData.password,
            businessName: formData.businessName,
            mode: "new" as const,
          };

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-reseller`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify(requestBody),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Error al crear embajador");
      }

      const successMessage = mode === "existing" && searchedUser
        ? `${formData.firstName} ${formData.lastName} fue vinculado con ${searchedUser.locations.length} subcuentas existentes`
        : `${formData.firstName} ${formData.lastName} ahora puede gestionar subcuentas`;

      toast({
        title: mode === "existing" ? "Embajador vinculado" : "Embajador creado",
        description: successMessage,
      });

      resetDialog();
      onSuccess();
    } catch (error: unknown) {
      console.error("Error creating reseller:", error);
      const errorMessage = error instanceof Error ? error.message : "Error al crear embajador";
      toast({
        title: "Error",
        description: errorMessage,
        variant: "destructive",
      });
    }
    setLoading(false);
  };

  const isFormValid = mode === "existing"
    ? formData.firstName && formData.lastName && formData.email && formData.password && searchedUser
    : formData.firstName && formData.lastName && formData.email && formData.password && formData.businessName;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Crear Embajador</DialogTitle>
          <DialogDescription>
            Crea un nuevo embajador o vincula un usuario GHL existente con sus subcuentas.
          </DialogDescription>
        </DialogHeader>

        <Tabs value={mode} onValueChange={(v) => {
          setMode(v as "new" | "existing");
          setSearchedUser(null);
          setSearchStatus("idle");
        }}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="new" className="flex items-center gap-2">
              <User className="h-4 w-4" />
              <span className="hidden sm:inline">Nuevo</span>
            </TabsTrigger>
            <TabsTrigger value="existing" className="flex items-center gap-2">
              <Building2 className="h-4 w-4" />
              <span className="hidden sm:inline">Usuario Existente</span>
            </TabsTrigger>
          </TabsList>

          <form onSubmit={handleSubmit} className="space-y-4 mt-4">
            {/* Existing User Mode - User Selector */}
            <TabsContent value="existing" className="mt-0 space-y-4">
              <div className="space-y-2">
                <Label>Buscar Usuario GHL por Email</Label>
                <div className="flex gap-2">
                  <Input
                    type="email"
                    value={searchEmail}
                    onChange={(e) => {
                      setSearchEmail(e.target.value);
                      if (searchStatus !== "idle") {
                        setSearchStatus("idle");
                        setSearchedUser(null);
                      }
                    }}
                    placeholder="usuario@ejemplo.com"
                    className="flex-1"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleSearch}
                    disabled={!searchEmail.trim() || searchStatus === "searching"}
                  >
                    {searchStatus === "searching" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </div>

              {/* Search Results */}
              {searchStatus === "found" && searchedUser && (
                <div className="space-y-3 animate-in fade-in">
                  <div className="flex items-center gap-2 text-emerald-600">
                    <CheckCircle2 className="h-4 w-4" />
                    <span className="text-sm font-medium">Usuario encontrado</span>
                  </div>
                  
                  <div className="border rounded-md p-3 bg-muted/30">
                    <div className="text-sm font-medium">
                      {searchedUser.firstName} {searchedUser.lastName}
                    </div>
                    <div className="text-xs text-muted-foreground">{searchedUser.email}</div>
                  </div>

                  <div className="space-y-2">
                    <Label className="flex items-center gap-2">
                      <MapPin className="h-4 w-4" />
                      Subcuentas a importar ({searchedUser.locations.length})
                    </Label>
                    <div className="border rounded-md p-3 space-y-2 max-h-32 overflow-y-auto bg-muted/30">
                      {searchedUser.locations.map((loc) => (
                        <div key={loc.id} className="text-sm flex items-center gap-2">
                          <Building2 className="h-3 w-3 text-muted-foreground shrink-0" />
                          <span className="font-medium">{loc.name}</span>
                          {loc.email && (
                            <span className="text-muted-foreground text-xs">({loc.email})</span>
                          )}
                        </div>
                      ))}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Estas subcuentas serán importadas automáticamente
                    </p>
                  </div>
                </div>
              )}

              {searchStatus === "not-found" && (
                <div className="flex items-center gap-2 text-amber-600 py-2">
                  <XCircle className="h-4 w-4" />
                  <span className="text-sm">No se encontró usuario con ese email en GHL</span>
                </div>
              )}

              {searchStatus === "error" && (
                <div className="flex items-center gap-2 text-destructive py-2">
                  <XCircle className="h-4 w-4" />
                  <span className="text-sm">{searchError}</span>
                </div>
              )}
            </TabsContent>

            {/* New User Mode - Business Name */}
            <TabsContent value="new" className="mt-0 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="businessName">Nombre del Negocio *</Label>
                <Input
                  id="businessName"
                  value={formData.businessName}
                  onChange={(e) =>
                    setFormData({ ...formData, businessName: e.target.value })
                  }
                  placeholder="Agencia XYZ"
                  required={mode === "new"}
                />
                <p className="text-xs text-muted-foreground">
                  Se usará para crear la subcuenta inicial del embajador
                </p>
              </div>
            </TabsContent>

            {/* Common Fields - Only show when not in existing mode, or when user is found */}
            {(mode === "new" || searchedUser) && (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="firstName">Nombre *</Label>
                    <Input
                      id="firstName"
                      value={formData.firstName}
                      onChange={(e) =>
                        setFormData({ ...formData, firstName: e.target.value })
                      }
                      placeholder="Juan"
                      required
                      disabled={mode === "existing" && !!searchedUser}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="lastName">Apellido *</Label>
                    <Input
                      id="lastName"
                      value={formData.lastName}
                      onChange={(e) =>
                        setFormData({ ...formData, lastName: e.target.value })
                      }
                      placeholder="Pérez"
                      required
                      disabled={mode === "existing" && !!searchedUser}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="email">Email *</Label>
                  <Input
                    id="email"
                    type="email"
                    value={formData.email}
                    onChange={(e) =>
                      setFormData({ ...formData, email: e.target.value })
                    }
                    placeholder="embajador@ejemplo.com"
                    required
                    disabled={mode === "existing" && !!searchedUser}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="phone">Teléfono</Label>
                  <Input
                    id="phone"
                    type="tel"
                    value={formData.phone}
                    onChange={(e) =>
                      setFormData({ ...formData, phone: e.target.value })
                    }
                    placeholder="+1 555 123 4567"
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="password">Contraseña *</Label>
                  <Input
                    id="password"
                    type="password"
                    value={formData.password}
                    onChange={(e) =>
                      setFormData({ ...formData, password: e.target.value })
                    }
                    placeholder="••••••••"
                    required
                    minLength={8}
                  />
                  <p className="text-xs text-muted-foreground">
                    {mode === "existing" 
                      ? "Mínimo 8 caracteres. Solo para acceso a esta plataforma."
                      : "Mínimo 8 caracteres. Se usará para la plataforma y para GHL."
                    }
                  </p>
                </div>
              </>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={loading || !isFormValid}>
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {mode === "existing" ? "Vinculando..." : "Creando..."}
                  </>
                ) : mode === "existing" ? (
                  "Vincular Embajador"
                ) : (
                  "Crear Embajador"
                )}
              </Button>
            </DialogFooter>
          </form>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};

export default CreateResellerDialog;
