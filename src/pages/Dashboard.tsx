import { useEffect, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useUserRole } from "@/hooks/useUserRole";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { Plus, RefreshCw, Download, Loader2 } from "lucide-react";
import CreateSubaccountDialog from "@/components/CreateSubaccountDialog";
import DeleteSubaccountDialog from "@/components/DeleteSubaccountDialog";
import UpdateBrandingDialog from "@/components/UpdateBrandingDialog";
import UpdateStatusDialog from "@/components/UpdateStatusDialog";
import SubaccountCard from "@/components/SubaccountCard";
import { DashboardLayout } from "@/components/DashboardLayout";
import type { Tables } from "@/integrations/supabase/types";

type Subaccount = Tables<"ghl_subaccounts">;

const Dashboard = () => {
  const { session, loading: authLoading, getAccessToken } = useAuth();
  const { isReseller, loading: roleLoading } = useUserRole();
  const [subaccounts, setSubaccounts] = useState<Subaccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [brandingDialogOpen, setBrandingDialogOpen] = useState(false);
  const [statusDialogOpen, setStatusDialogOpen] = useState(false);
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [selectedSubaccount, setSelectedSubaccount] = useState<Subaccount | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [checkingConnection, setCheckingConnection] = useState(true);
  const navigate = useNavigate();
  const { toast } = useToast();
  const [searchParams] = useSearchParams();


  useEffect(() => {
    if (searchParams.get("connected") === "true") {
      toast({
        title: "¡Conectado!",
        description: "Conexión OAuth establecida exitosamente.",
      });
      setIsConnected(true);
      navigate("/dashboard", { replace: true });
    }
  }, [searchParams, toast, navigate]);

  useEffect(() => {
    if (!authLoading && session) {
      checkConnection();
      fetchSubaccounts();
    }
  }, [authLoading, session]);

  // Re-fetch when tab becomes visible again
  // DashboardLayout guarantees there's an active session
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkConnection();
        fetchSubaccounts();
      }
    };
    
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Safety timeout to prevent infinite loading
  useEffect(() => {
    if (!loading) return;
    
    const timeout = setTimeout(() => {
      setLoading(false);
      console.warn('Loading timeout reached');
    }, 15000);

    return () => clearTimeout(timeout);
  }, [loading]);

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

  const fetchSubaccounts = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("list-subaccounts");

      if (error) {
        throw error;
      }

      if (data?.subaccounts) {
        setSubaccounts(data.subaccounts);
      }
    } catch (error) {
      console.error("Error fetching subaccounts:", error);
      toast({
        title: "Error",
        description: "Failed to fetch subaccounts",
        variant: "destructive",
      });
    }
    setLoading(false);
  };

  const syncFromGHL = async () => {
    setSyncing(true);
    try {
      const { data, error } = await supabase.functions.invoke("sync-ghl-subaccounts");

      if (error) {
        throw error;
      }

      if (data?.subaccounts) {
        setSubaccounts(data.subaccounts);
      }

      toast({
        title: "Sincronización completada",
        description:
          data?.message ||
          (data?.synced > 0
            ? `Se sincronizaron ${data.synced} nuevas subcuentas desde GHL.`
            : "Todas las subcuentas ya están sincronizadas."),
      });
    } catch (error: any) {
      console.error("Error syncing from GHL:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to sync subaccounts from GHL",
        variant: "destructive",
      });
    }
    setSyncing(false);
  };

  const handleSubaccountCreated = () => {
    setDialogOpen(false);
    fetchSubaccounts();
    toast({
      title: "Success",
      description: "Subaccount created successfully!",
    });
  };

  const handleDeleteClick = (locationId: string) => {
    const subaccount = subaccounts.find((s) => s.ghl_location_id === locationId);
    setSelectedLocationId(locationId);
    setSelectedSubaccount(subaccount || null);
    setDeleteDialogOpen(true);
  };

  const handleUpdateBrandingClick = (subaccount: Subaccount) => {
    setSelectedSubaccount(subaccount);
    setBrandingDialogOpen(true);
  };

  const handleUpdateStatusClick = (subaccount: Subaccount) => {
    setSelectedSubaccount(subaccount);
    setStatusDialogOpen(true);
  };

  const handleDeleteSuccess = () => {
    fetchSubaccounts();
  };

  const handleBrandingSuccess = () => {
    fetchSubaccounts();
  };

  const handleStatusSuccess = () => {
    fetchSubaccounts();
  };

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">Subcuentas</h1>
            <p className="text-sm text-muted-foreground sm:text-base">Gestiona las subcuentas de tus clientes</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!isReseller && (
              <Button
                variant="outline"
                size="sm"
                onClick={syncFromGHL}
                disabled={syncing || !isConnected || checkingConnection}
                title="Sincronizar desde GHL"
                className="flex-1 sm:flex-none"
              >
                <Download className={`mr-2 h-4 w-4 ${syncing ? "animate-bounce" : ""}`} />
                <span className="hidden xs:inline">{syncing ? "Sincronizando..." : "Sync GHL"}</span>
                <span className="xs:hidden">Sync</span>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                checkConnection();
                fetchSubaccounts();
              }}
              disabled={loading}
              className="flex-1 sm:flex-none"
            >
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden xs:inline">Refresh</span>
            </Button>
            <Button 
              size="sm"
              onClick={() => setDialogOpen(true)} 
              disabled={!isConnected || checkingConnection}
              className="w-full sm:w-auto"
            >
              <Plus className="mr-2 h-4 w-4" />
              Nueva Subcuenta
            </Button>
          </div>
        </div>

        {checkingConnection ? (
          <Card>
            <CardContent className="flex items-center justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </CardContent>
          </Card>
        ) : loading ? (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <Card key={i} className="animate-pulse">
                <CardHeader>
                  <div className="h-6 w-3/4 rounded bg-muted" />
                  <div className="h-4 w-1/2 rounded bg-muted" />
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    <div className="h-4 w-full rounded bg-muted" />
                    <div className="h-4 w-2/3 rounded bg-muted" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : subaccounts.length === 0 ? (
          <Card className="text-center">
            <CardHeader>
              <CardTitle>Sin Subcuentas</CardTitle>
              <CardDescription>
                {isConnected
                  ? "Crea tu primera subcuenta o sincroniza desde GHL"
                  : "Conecta tu cuenta de Guajira Lab primero para crear subcuentas"}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex justify-center gap-2">
              {isConnected ? (
                <>
                  {!isReseller && (
                    <Button variant="outline" onClick={syncFromGHL} disabled={syncing}>
                      <Download className="mr-2 h-4 w-4" />
                      {syncing ? "Sincronizando..." : "Sync from GHL"}
                    </Button>
                  )}
                  <Button onClick={() => setDialogOpen(true)}>
                    <Plus className="mr-2 h-4 w-4" />
                    Crear Subcuenta
                  </Button>
                </>
              ) : (
                <Button onClick={() => navigate("/dashboard/connection")}>
                  Ir a Conexión
                </Button>
              )}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {subaccounts.map((subaccount) => (
              <SubaccountCard
                key={subaccount.id}
                subaccount={subaccount}
                onDelete={handleDeleteClick}
                onUpdateBranding={handleUpdateBrandingClick}
                onUpdateStatus={handleUpdateStatusClick}
              />
            ))}
          </div>
        )}
      </div>

      <CreateSubaccountDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSuccess={handleSubaccountCreated}
      />

      <DeleteSubaccountDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        locationId={selectedLocationId}
        businessName={selectedSubaccount?.business_name || ""}
        onSuccess={handleDeleteSuccess}
      />

      <UpdateBrandingDialog
        open={brandingDialogOpen}
        onOpenChange={setBrandingDialogOpen}
        subaccount={selectedSubaccount}
        onSuccess={handleBrandingSuccess}
      />

      <UpdateStatusDialog
        open={statusDialogOpen}
        onOpenChange={setStatusDialogOpen}
        subaccount={selectedSubaccount}
        onSuccess={handleStatusSuccess}
      />
    </DashboardLayout>
  );
};

export default Dashboard;
