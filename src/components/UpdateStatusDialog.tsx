import { useState } from "react";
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
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Pause, Play } from "lucide-react";
import type { Tables } from "@/integrations/supabase/types";

type Subaccount = Tables<"ghl_subaccounts">;

interface UpdateStatusDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subaccount: Subaccount | null;
  onSuccess: () => void;
}

const UpdateStatusDialog = ({
  open,
  onOpenChange,
  subaccount,
  onSuccess,
}: UpdateStatusDialogProps) => {
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();

  const isActive = subaccount?.status === "active";
  const newStatus = isActive ? "paused" : "active";  // GHL uses 'paused' not 'inactive'

  const handleUpdateStatus = async () => {
    if (!subaccount) return;

    setLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        throw new Error("No authenticated session");
      }

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/update-subaccount-status`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            locationId: subaccount.ghl_location_id,
            status: newStatus,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        const detail =
          data?.details && typeof data.details === "string"
            ? ` (${data.details.slice(0, 200)})`
            : "";
        throw new Error((data?.error || "Failed to update status") + detail);
      }

      toast({
        title: isActive ? "Subcuenta Pausada" : "Subcuenta Activada",
        description: data.message,
      });

      onOpenChange(false);
      onSuccess();
    } catch (error: any) {
      console.error("Error updating status:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to update subaccount status",
        variant: "destructive",
      });
    }
    setLoading(false);
  };

  if (!subaccount) return null;

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            {isActive ? (
              <>
                <Pause className="h-5 w-5 text-amber-500" />
                Pausar Subcuenta
              </>
            ) : (
              <>
                <Play className="h-5 w-5 text-emerald-500" />
                Activar Subcuenta
              </>
            )}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isActive ? (
              <>
                ¿Estás seguro de que deseas pausar la subcuenta{" "}
                <span className="font-semibold text-foreground">
                  {subaccount.business_name}
                </span>
                ? Los usuarios no podrán acceder a la plataforma mientras esté
                pausada.
              </>
            ) : (
              <>
                ¿Deseas activar la subcuenta{" "}
                <span className="font-semibold text-foreground">
                  {subaccount.business_name}
                </span>
                ? Los usuarios podrán acceder nuevamente a la plataforma.
              </>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            onClick={handleUpdateStatus}
            disabled={loading}
            className={
              isActive
                ? "bg-amber-500 hover:bg-amber-600"
                : "bg-emerald-500 hover:bg-emerald-600"
            }
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {isActive ? "Pausando..." : "Activando..."}
              </>
            ) : isActive ? (
              <>
                <Pause className="mr-2 h-4 w-4" />
                Pausar
              </>
            ) : (
              <>
                <Play className="mr-2 h-4 w-4" />
                Activar
              </>
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default UpdateStatusDialog;
