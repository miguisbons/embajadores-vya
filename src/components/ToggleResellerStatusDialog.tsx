import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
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
import { Loader2, AlertTriangle, Play, Pause } from "lucide-react";

interface Reseller {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  email: string;
  status?: string;
}

interface ToggleResellerStatusDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reseller: Reseller | null;
  onSuccess: () => void;
}

const ToggleResellerStatusDialog = ({
  open,
  onOpenChange,
  reseller,
  onSuccess,
}: ToggleResellerStatusDialogProps) => {
  const [loading, setLoading] = useState(false);
  const [subaccountCount, setSubaccountCount] = useState(0);
  const [loadingCount, setLoadingCount] = useState(true);

  const isPaused = reseller?.status === 'paused';
  const action = isPaused ? 'activate' : 'pause';

  useEffect(() => {
    const fetchSubaccountCount = async () => {
      if (!reseller) return;
      
      setLoadingCount(true);
      try {
        const { count, error } = await supabase
          .from('ghl_subaccounts')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', reseller.user_id);

        if (!error && count !== null) {
          setSubaccountCount(count);
        }
      } catch (error) {
        console.error('Error fetching subaccount count:', error);
      }
      setLoadingCount(false);
    };

    if (open && reseller) {
      fetchSubaccountCount();
    }
  }, [open, reseller]);

  const handleConfirm = async () => {
    if (!reseller) return;

    setLoading(true);
    try {
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/toggle-reseller-status`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
          },
          body: JSON.stringify({
            resellerId: reseller.id,
            action: action,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Error al procesar la solicitud');
      }

      onSuccess();
      onOpenChange(false);
    } catch (error: unknown) {
      console.error('Error toggling reseller status:', error);
      // Toast will be shown by parent component
    } finally {
      setLoading(false);
    }
  };

  if (!reseller) return null;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            {isPaused ? (
              <>
                <Play className="h-5 w-5 text-primary" />
                Activar Embajador
              </>
            ) : (
              <>
                <Pause className="h-5 w-5 text-destructive" />
                Pausar Embajador
              </>
            )}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-4">
            <p>
              {isPaused ? (
                <>
                  ¿Estás seguro de que deseas <strong>activar</strong> a{" "}
                  <strong>{reseller.first_name} {reseller.last_name}</strong>?
                </>
              ) : (
                <>
                  ¿Estás seguro de que deseas <strong>pausar</strong> a{" "}
                  <strong>{reseller.first_name} {reseller.last_name}</strong>?
                </>
              )}
            </p>

            <div className="rounded-lg border border-border bg-muted/50 p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-amber-500 mt-0.5" />
                <div className="space-y-2 text-sm">
                  {isPaused ? (
                    <>
                      <p className="font-medium">Esta acción:</p>
                      <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                        <li>Restaurará el acceso del embajador a la plataforma</li>
                        <li>Reactivará su cuenta en GoHighLevel</li>
                        {loadingCount ? (
                          <li className="flex items-center gap-2">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Contando subcuentas...
                          </li>
                        ) : (
                          <li>
                            Activará <strong>{subaccountCount}</strong> subcuenta(s) asociada(s)
                          </li>
                        )}
                      </ul>
                    </>
                  ) : (
                    <>
                      <p className="font-medium">Esta acción:</p>
                      <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                        <li>Bloqueará el acceso del embajador a la plataforma</li>
                        <li>Deshabilitará su cuenta en GoHighLevel</li>
                        {loadingCount ? (
                          <li className="flex items-center gap-2">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Contando subcuentas...
                          </li>
                        ) : (
                          <li>
                            Pausará <strong>{subaccountCount}</strong> subcuenta(s) de sus clientes
                          </li>
                        )}
                      </ul>
                    </>
                  )}
                </div>
              </div>
            </div>

            {!isPaused && subaccountCount > 0 && (
              <p className="text-xs text-muted-foreground">
                Los clientes del embajador no podrán acceder a sus cuentas mientras esté pausado.
              </p>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleConfirm}
            disabled={loading || loadingCount}
            className={isPaused ? '' : 'bg-destructive text-destructive-foreground hover:bg-destructive/90'}
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Procesando...
              </>
            ) : isPaused ? (
              <>
                <Play className="mr-2 h-4 w-4" />
                Activar
              </>
            ) : (
              <>
                <Pause className="mr-2 h-4 w-4" />
                Pausar
              </>
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default ToggleResellerStatusDialog;
