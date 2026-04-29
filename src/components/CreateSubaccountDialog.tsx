import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { useUserRole } from '@/hooks/useUserRole';
import { Separator } from '@/components/ui/separator';
import { COUNTRIES } from '@/lib/countries';

interface CreateSubaccountDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

const timezones = [
  { value: 'America/Bogota', label: 'Bogotá / Lima / Quito (GMT-5)' },
  { value: 'America/Mexico_City', label: 'Ciudad de México (GMT-6)' },
  { value: 'America/Argentina/Buenos_Aires', label: 'Buenos Aires (GMT-3)' },
  { value: 'America/Santiago', label: 'Santiago de Chile (GMT-4)' },
  { value: 'America/Caracas', label: 'Caracas (GMT-4)' },
  { value: 'America/New_York', label: 'Nueva York / ET (GMT-5)' },
  { value: 'America/Chicago', label: 'Chicago / CT (GMT-6)' },
  { value: 'America/Denver', label: 'Denver / MT (GMT-7)' },
  { value: 'America/Los_Angeles', label: 'Los Ángeles / PT (GMT-8)' },
  { value: 'Europe/Madrid', label: 'Madrid (GMT+1)' },
  { value: 'Europe/London', label: 'Londres (GMT)' },
  { value: 'Europe/Paris', label: 'París (CET)' },
];

interface Snapshot {
  id: string;
  name: string;
}

const CreateSubaccountDialog = ({ open, onOpenChange, onSuccess }: CreateSubaccountDialogProps) => {
  const [loading, setLoading] = useState(false);
  const { isReseller } = useUserRole();
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [snapshotsLoading, setSnapshotsLoading] = useState(false);
  const [formData, setFormData] = useState({
    businessName: '',
    email: '',
    phone: '',
    address: '',
    city: '',
    state: '',
    country: 'US',
    timezone: 'America/New_York',
    snapshotId: '',
    // Client fields for resellers
    endUserFirstName: '',
    endUserLastName: '',
  });
  const { toast } = useToast();

  useEffect(() => {
    if (open) {
      fetchSnapshots();
    }
  }, [open]);

  const fetchSnapshots = async () => {
    setSnapshotsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/list-snapshots`,
        {
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        }
      );

      const data = await response.json();
      if (data.snapshots && Array.isArray(data.snapshots)) {
        setSnapshots(data.snapshots);
      }
    } catch (error) {
      console.error('Error fetching snapshots:', error);
    }
    setSnapshotsLoading(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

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
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/create-subaccount`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify(formData),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to create subaccount');
      }

      setFormData({
        businessName: '',
        email: '',
        phone: '',
        address: '',
        city: '',
        state: '',
        country: 'US',
        timezone: 'America/New_York',
        snapshotId: '',
        endUserFirstName: '',
        endUserLastName: '',
      });
      onSuccess();
    } catch (error: any) {
      console.error('Error creating subaccount:', error);
      toast({
        title: 'Error',
        description: error.message || 'Failed to create subaccount',
        variant: 'destructive',
      });
    }
    setLoading(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Crear Nueva Subcuenta</DialogTitle>
          <DialogDescription>
            Completa los datos para crear una nueva subcuenta para tu cliente
          </DialogDescription>
        </DialogHeader>
        
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="businessName">Nombre del Negocio *</Label>
            <Input
              id="businessName"
              value={formData.businessName}
              onChange={(e) => setFormData({ ...formData, businessName: e.target.value })}
              placeholder="Ej: Mi Empresa S.A.S."
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">Correo Electrónico *</Label>
            <Input
              id="email"
              type="email"
              value={formData.email}
              onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              placeholder="contacto@miempresa.com"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="phone">Teléfono</Label>
            <Input
              id="phone"
              type="tel"
              value={formData.phone}
              onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
              placeholder="+57 300 123 4567"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="address">Dirección</Label>
            <Input
              id="address"
              value={formData.address}
              onChange={(e) => setFormData({ ...formData, address: e.target.value })}
              placeholder="Calle 123 #45-67"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="city">Ciudad</Label>
              <Input
                id="city"
                value={formData.city}
                onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                placeholder="Bogotá"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="state">Departamento / Estado</Label>
              <Input
                id="state"
                value={formData.state}
                onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                placeholder="Cundinamarca"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="country">País</Label>
              <Select
                value={formData.country}
                onValueChange={(value) => setFormData({ ...formData, country: value })}
              >
                <SelectTrigger id="country">
                  <SelectValue placeholder="Selecciona un país" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {COUNTRIES.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="timezone">Zona Horaria</Label>
              <Select 
                value={formData.timezone} 
                onValueChange={(value) => setFormData({ ...formData, timezone: value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecciona zona" />
                </SelectTrigger>
                <SelectContent>
                  {timezones.map((tz) => (
                    <SelectItem key={tz.value} value={tz.value}>
                      {tz.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {snapshots.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="snapshotId">Snapshot (opcional)</Label>
              <Select
                value={formData.snapshotId}
                onValueChange={(value) => setFormData({ ...formData, snapshotId: value === 'none' ? '' : value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder={snapshotsLoading ? 'Cargando snapshots...' : 'Sin snapshot'} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sin snapshot</SelectItem>
                  {snapshots.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {isReseller && (
            <>
              <Separator className="my-4" />
              <div className="space-y-4">
                <h4 className="text-sm font-medium text-muted-foreground">
                  Datos del Cliente (Usuario Final)
                </h4>
                
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="endUserFirstName">Nombre del Cliente *</Label>
                    <Input
                      id="endUserFirstName"
                      value={formData.endUserFirstName}
                      onChange={(e) => setFormData({ ...formData, endUserFirstName: e.target.value })}
                      placeholder="Juan"
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="endUserLastName">Apellido del Cliente *</Label>
                    <Input
                      id="endUserLastName"
                      value={formData.endUserLastName}
                      onChange={(e) => setFormData({ ...formData, endUserLastName: e.target.value })}
                      placeholder="Pérez"
                      required
                    />
                  </div>
                </div>

                <p className="text-xs text-muted-foreground">
                  El email de la subcuenta se usará como email del cliente. La contraseña se genera automáticamente y el cliente recibirá un correo de activación.
                </p>
              </div>
            </>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={loading}>
              {loading ? 'Creando...' : 'Crear Subcuenta'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default CreateSubaccountDialog;
