import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { Lock, CheckCircle, AlertCircle } from 'lucide-react';
import vackstagesLogo from '@/assets/vackstages-logo.png';
import { CoreByVA } from '@/components/CoreByVA';

const ResetPassword = () => {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    const hash = window.location.hash;
    if (hash.includes('error=') || hash.includes('error_code=')) {
      const params = new URLSearchParams(hash.substring(1));
      const errDesc = params.get('error_description') || params.get('error') || 'Enlace inválido';
      setLinkError(decodeURIComponent(errDesc.replace(/\+/g, ' ')));
      return;
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || (event === 'SIGNED_IN' && session)) {
        setSessionReady(true);
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) setSessionReady(true);
    });

    const timeout = setTimeout(() => {
      setSessionReady((prev) => {
        if (!prev) setLinkError('El enlace de recuperación es inválido o ha expirado. Solicita uno nuevo.');
        return prev;
      });
    }, 3000);

    return () => {
      subscription.unsubscribe();
      clearTimeout(timeout);
    };
  }, []);

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();

    if (password !== confirmPassword) {
      toast({ title: 'Error', description: 'Las contraseñas no coinciden', variant: 'destructive' });
      return;
    }

    if (password.length < 8) {
      toast({ title: 'Error', description: 'La contraseña debe tener al menos 8 caracteres', variant: 'destructive' });
      return;
    }

    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });

    if (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } else {
      setSuccess(true);
      await supabase.auth.signOut();
      setTimeout(() => navigate('/auth'), 3000);
    }
    setLoading(false);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-md animate-fade-in">
        <div className="mb-8 text-center">
          <img src={vackstagesLogo} alt="Core by VA" className="mx-auto mb-6 h-20 object-contain" />
          <CoreByVA size="lg" className="justify-center" />
          <p className="mt-3 text-sm text-muted-foreground">
            Restablece tu contraseña de forma segura
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card/60 p-6 shadow-2xl backdrop-blur-sm sm:p-8 brand-glow">
          {success ? (
            <div className="space-y-4 text-center">
              <CheckCircle className="mx-auto h-12 w-12 text-primary" />
              <h2 className="text-xl font-bold text-foreground">Contraseña actualizada</h2>
              <p className="text-sm text-muted-foreground">
                Tu contraseña ha sido cambiada exitosamente. Redirigiendo al login...
              </p>
            </div>
          ) : linkError ? (
            <div className="space-y-4 text-center">
              <AlertCircle className="mx-auto h-12 w-12 text-destructive" />
              <h2 className="text-xl font-bold text-foreground">Enlace inválido</h2>
              <p className="text-sm text-muted-foreground">{linkError}</p>
              <Button onClick={() => navigate('/auth')} className="w-full bg-brand-gradient text-white hover:opacity-90">
                Volver al login
              </Button>
            </div>
          ) : !sessionReady ? (
            <div className="space-y-4 text-center">
              <h2 className="text-xl font-bold text-foreground">Restablecer contraseña</h2>
              <p className="text-sm text-muted-foreground">Verificando enlace...</p>
            </div>
          ) : (
            <>
              <h2 className="mb-6 text-center text-xl font-bold text-foreground">Nueva contraseña</h2>
              <form onSubmit={handleResetPassword} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="new-password" className="text-sm font-medium text-foreground">
                    Nueva contraseña
                  </Label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="new-password"
                      type="password"
                      placeholder="Mínimo 8 caracteres"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      className="h-12 border-border bg-background pl-11 text-sm focus-visible:ring-primary"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-password" className="text-sm font-medium text-foreground">
                    Confirmar contraseña
                  </Label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="confirm-password"
                      type="password"
                      placeholder="Repite la contraseña"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      className="h-12 border-border bg-background pl-11 text-sm focus-visible:ring-primary"
                    />
                  </div>
                </div>
                <Button
                  type="submit"
                  className="h-12 w-full bg-brand-gradient text-sm font-semibold uppercase tracking-wider text-white shadow-lg transition-all hover:opacity-90 hover:brand-glow"
                  disabled={loading}
                >
                  {loading ? 'Guardando...' : 'Cambiar contraseña'}
                </Button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ResetPassword;
