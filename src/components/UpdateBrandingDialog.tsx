import { useState, useEffect, useRef } from 'react';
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
import { useToast } from '@/hooks/use-toast';
import { useUserRole } from '@/hooks/useUserRole';
import { Image as ImageIcon, Upload, Loader2, X } from 'lucide-react';
import type { Tables } from '@/integrations/supabase/types';

type Subaccount = Tables<'ghl_subaccounts'>;

interface UpdateBrandingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subaccount: Subaccount | null;
  onSuccess: () => void;
}

const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2MB
const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml', 'image/webp'];

const UpdateBrandingDialog = ({
  open,
  onOpenChange,
  subaccount,
  onSuccess,
}: UpdateBrandingDialogProps) => {
  const [logoUrl, setLogoUrl] = useState('');
  const [logoHeight, setLogoHeight] = useState(75);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const { isOwner } = useUserRole();

  useEffect(() => {
    if (open && subaccount) {
      setLogoUrl(subaccount.custom_logo_url || '');
      setLogoHeight(subaccount.custom_logo_height || 75);
    }
  }, [open, subaccount]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ACCEPTED_TYPES.includes(file.type)) {
      toast({
        title: 'Formato no soportado',
        description: 'Usa PNG, JPG, SVG o WebP.',
        variant: 'destructive',
      });
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      toast({
        title: 'Archivo demasiado grande',
        description: 'El logo debe pesar menos de 2 MB.',
        variant: 'destructive',
      });
      return;
    }

    setUploading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('No autenticado');

      const ext = file.name.split('.').pop() || 'png';
      const filename = `${user.id}/${subaccount?.ghl_location_id || 'default'}-${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from('subaccount-logos')
        .upload(filename, file, {
          cacheControl: '3600',
          upsert: true,
        });

      if (uploadError) throw uploadError;

      const { data: publicUrl } = supabase.storage
        .from('subaccount-logos')
        .getPublicUrl(filename);

      setLogoUrl(publicUrl.publicUrl);

      toast({
        title: 'Logo cargado',
        description: 'Recuerda guardar para aplicar los cambios.',
      });
    } catch (error: any) {
      console.error('Error uploading logo:', error);
      toast({
        title: 'Error al subir',
        description: error.message || 'No se pudo subir el logo.',
        variant: 'destructive',
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Guardar directo (owner y embajador) — auto-aplica a GHL vía la auto JS existente
  const handleSave = async () => {
    if (!subaccount) return;

    setSaving(true);
    try {
      const { error } = await supabase
        .from('ghl_subaccounts')
        .update({
          custom_logo_url: logoUrl.trim() || null,
          custom_logo_height: logoHeight,
        })
        .eq('id', subaccount.id);

      if (error) throw error;

      toast({
        title: '✓ Logo guardado',
        description: 'Se aplicará automáticamente en GoHighLevel en menos de 2 minutos.',
      });

      onSuccess();
      onOpenChange(false);
    } catch (error: any) {
      console.error('Error saving logo:', error);
      toast({
        title: 'Error',
        description: error.message || 'No se pudo guardar.',
        variant: 'destructive',
      });
    }
    setSaving(false);
  };

  const handleClearLogo = () => {
    setLogoUrl('');
  };

  const isValidUrl = (url: string) => {
    if (!url.trim()) return true;
    try {
      new URL(url);
      return true;
    } catch {
      return false;
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ImageIcon className="h-5 w-5 text-primary" />
            Personalizar Logo
          </DialogTitle>
          <DialogDescription>
            Sube el logo de <strong className="text-foreground">{subaccount?.business_name}</strong>. Se aplicará automáticamente en GoHighLevel.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Upload zone */}
          <div className="space-y-2">
            <Label>Subir imagen del logo</Label>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="group relative flex w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border bg-muted/30 p-6 transition-all hover:border-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-8 w-8 animate-spin text-primary" />
                  <span className="text-sm text-muted-foreground">Subiendo logo…</span>
                </>
              ) : (
                <>
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary transition-transform group-hover:scale-110">
                    <Upload className="h-5 w-5" />
                  </div>
                  <span className="text-sm font-medium text-foreground">
                    Haz clic para seleccionar tu logo
                  </span>
                  <span className="text-xs text-muted-foreground">
                    PNG, JPG, SVG o WebP · máx. 2 MB
                  </span>
                </>
              )}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_TYPES.join(',')}
              onChange={handleFileSelect}
              className="hidden"
            />
          </div>

          {/* Optional: pegar URL manual (owner) */}
          {isOwner && (
            <div className="space-y-2">
              <Label htmlFor="logoUrl" className="text-xs text-muted-foreground">
                O pegar URL del logo manualmente
              </Label>
              <Input
                id="logoUrl"
                value={logoUrl}
                onChange={(e) => setLogoUrl(e.target.value)}
                placeholder="https://..."
                className={!isValidUrl(logoUrl) ? 'border-destructive' : ''}
              />
            </div>
          )}

          {/* Logo height */}
          <div className="space-y-2">
            <Label htmlFor="logoHeight">Altura del logo (px)</Label>
            <Input
              id="logoHeight"
              type="number"
              value={logoHeight}
              onChange={(e) =>
                setLogoHeight(Math.max(20, Math.min(200, parseInt(e.target.value) || 75)))
              }
              min={20}
              max={200}
            />
            <p className="text-xs text-muted-foreground">Recomendado: 75 px</p>
          </div>

          {/* Preview */}
          {logoUrl.trim() && isValidUrl(logoUrl) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Vista previa</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearLogo}
                  className="h-7 gap-1 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <X className="h-3 w-3" />
                  Quitar
                </Button>
              </div>
              <div className="flex items-center justify-center rounded-lg border border-border bg-card p-6">
                <img
                  src={logoUrl}
                  alt="Vista previa del logo"
                  style={{ height: `${logoHeight}px` }}
                  className="max-w-full object-contain"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              </div>
            </div>
          )}

          <div className="rounded-lg border border-primary/20 bg-primary/5 p-3">
            <p className="text-xs text-foreground/80">
              💡 Tu logo se aplicará automáticamente en GoHighLevel la próxima vez que tu cliente abra su panel. No necesitas hacer nada más.
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={saving || uploading || !isValidUrl(logoUrl)}>
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Guardando…
              </>
            ) : (
              'Guardar y aplicar'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default UpdateBrandingDialog;
