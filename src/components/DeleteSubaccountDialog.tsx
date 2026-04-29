import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { AlertTriangle } from 'lucide-react';

interface DeleteSubaccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locationId: string | null;
  businessName: string;
  onSuccess: () => void;
}

const DeleteSubaccountDialog = ({ 
  open, 
  onOpenChange, 
  locationId, 
  businessName,
  onSuccess 
}: DeleteSubaccountDialogProps) => {
  const [loading, setLoading] = useState(false);
  const [deleteTwilio, setDeleteTwilio] = useState(false);
  const { toast } = useToast();

  const handleDelete = async () => {
    if (!locationId) return;
    
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        toast({
          title: 'Error',
          description: 'You must be logged in',
          variant: 'destructive',
        });
        return;
      }

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/delete-subaccount`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ 
            locationId,
            deleteTwilioAccount: deleteTwilio 
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to delete subaccount');
      }

      toast({
        title: 'Subaccount eliminado',
        description: data.message || 'La subcuenta será eliminada permanentemente en 24 horas.',
      });
      
      onSuccess();
      onOpenChange(false);
    } catch (error: any) {
      console.error('Error deleting subaccount:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to delete subaccount',
        variant: 'destructive',
      });
    }
    setLoading(false);
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            ¿Eliminar subcuenta?
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-3">
            <p>
              Estás a punto de eliminar <strong>{businessName}</strong>. Esta acción programará la eliminación permanente.
            </p>
            <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              <strong>Nota:</strong> GHL tiene un período de gracia de 24 horas. Puedes cancelar la eliminación desde el dashboard de GHL durante ese tiempo.
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        
        <div className="flex items-center space-x-2 py-2">
          <Checkbox 
            id="deleteTwilio" 
            checked={deleteTwilio}
            onCheckedChange={(checked) => setDeleteTwilio(checked === true)}
          />
          <Label htmlFor="deleteTwilio" className="text-sm">
            También eliminar cuenta de Twilio asociada
          </Label>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Cancelar</AlertDialogCancel>
          <Button
            variant="destructive"
            onClick={handleDelete}
            disabled={loading}
          >
            {loading ? 'Eliminando...' : 'Eliminar Subcuenta'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};

export default DeleteSubaccountDialog;
