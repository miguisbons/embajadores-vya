import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { Mail, Lock, AlertCircle } from 'lucide-react';
import vackstagesLogo from '@/assets/vackstages-logo.png';
import { CoreByVA } from '@/components/CoreByVA';
import { Alert, AlertDescription } from '@/components/ui/alert';

const Auth = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPausedMessage, setShowPausedMessage] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();

  useEffect(() => {
    if (searchParams.get('paused') === 'true') {
      setShowPausedMessage(true);
    }
  }, [searchParams]);

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const redirectUrl = `${window.location.origin}/reset-password`;
    const { error } = await supabase.auth.resetPasswordForEmail(forgotEmail, {
      redirectTo: redirectUrl,
    });
    if (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' });
    } else {
      setForgotSent(true);
      toast({ title: 'Correo enviado', description: 'Revisa tu bandeja de entrada para restablecer tu contraseña.' });
    }
    setLoading(false);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setShowPausedMessage(false);

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive',
      });
    } else if (data.user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('status')
        .eq('user_id', data.user.id)
        .single();

      if (profile?.status === 'paused') {
        await supabase.auth.signOut();
        setShowPausedMessage(true);
        setLoading(false);
        return;
      }

      navigate('/dashboard');
    }
    setLoading(false);
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[hsl(220_70%_3%)] px-4 py-12 sm:px-6">
      {/* Premium ambient backdrop */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        {/* Deep base */}
        <div className="absolute inset-0 bg-[hsl(220_70%_3%)]" />

        {/* Aurora — diagonal soft gradient sweep */}
        <div
          className="absolute inset-0 opacity-70"
          style={{
            background:
              'radial-gradient(ellipse 70% 50% at 20% 30%, hsl(160 84% 35% / 0.22) 0%, transparent 60%), radial-gradient(ellipse 70% 50% at 80% 70%, hsl(217 91% 55% / 0.22) 0%, transparent 60%)',
          }}
        />

        {/* Subtle conic shimmer */}
        <div
          className="absolute inset-0 opacity-30"
          style={{
            background:
              'conic-gradient(from 200deg at 50% 50%, hsl(160 84% 40% / 0.15), hsl(220 70% 3% / 0) 25%, hsl(217 91% 55% / 0.18) 55%, hsl(220 70% 3% / 0) 80%, hsl(160 84% 40% / 0.12))',
            filter: 'blur(60px)',
          }}
        />

        {/* Grid texture — fine, almost invisible */}
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage:
              'linear-gradient(hsl(210 40% 98%) 1px, transparent 1px), linear-gradient(90deg, hsl(210 40% 98%) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
            maskImage:
              'radial-gradient(ellipse 70% 70% at 50% 50%, black 30%, transparent 80%)',
            WebkitMaskImage:
              'radial-gradient(ellipse 70% 70% at 50% 50%, black 30%, transparent 80%)',
          }}
        />

        {/* Noise / grain */}
        <div
          className="absolute inset-0 opacity-[0.06] mix-blend-overlay"
          style={{
            backgroundImage:
              "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
          }}
        />

        {/* Vignette to focus the center */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 60% 60% at 50% 50%, transparent 0%, hsl(220 80% 2% / 0.65) 100%)',
          }}
        />
      </div>

      <div className="relative z-10 w-full max-w-md animate-fade-in">
        {showPausedMessage && (
          <Alert variant="destructive" className="mb-6">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Tu cuenta ha sido suspendida. Contacta al administrador para más información.
            </AlertDescription>
          </Alert>
        )}

        {/* Logo hero — Core by arriba, isotipo VA debajo */}
        <div className="mb-8 flex flex-col items-center text-center">
          {/* Wordmark Core by — arriba */}
          <CoreByVA size="md" showLogo={false} className="justify-center" />

          <div className="relative -mt-1">
            {/* Halo glow detrás del logo */}
            <div
              aria-hidden
              className="absolute inset-0 -z-10 rounded-full blur-3xl"
              style={{
                background:
                  'radial-gradient(circle, hsl(160 84% 45% / 0.35) 0%, hsl(217 91% 55% / 0.25) 50%, transparent 75%)',
                transform: 'scale(1.5)',
              }}
            />
            <img
              src={vackstagesLogo}
              alt="Core by VA"
              className="relative h-20 w-auto object-contain drop-shadow-[0_0_24px_hsl(160_84%_45%/0.4)] sm:h-24"
            />
          </div>

          {/* Divider sutil */}
          <div className="mt-3 flex items-center gap-3">
            <span className="h-px w-8 bg-gradient-to-r from-transparent to-border" />
            <span className="text-[10px] font-medium uppercase tracking-[0.4em] text-muted-foreground/70">
              Bienvenido
            </span>
            <span className="h-px w-8 bg-gradient-to-l from-transparent to-border" />
          </div>

          <p className="mt-1.5 text-sm text-silver-light/80">
            a tu plataforma de embajadores
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card/70 p-6 shadow-2xl backdrop-blur-md sm:p-8 brand-glow">
          {showForgotPassword ? (
            forgotSent ? (
              <div className="space-y-4 text-center">
                <h2 className="text-lg font-semibold text-foreground">Correo enviado</h2>
                <p className="text-sm text-muted-foreground">
                  Hemos enviado un enlace de recuperación a <strong className="text-foreground">{forgotEmail}</strong>. Revisa tu bandeja de entrada.
                </p>
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => { setShowForgotPassword(false); setForgotSent(false); setForgotEmail(''); }}
                >
                  Volver al login
                </Button>
              </div>
            ) : (
              <form onSubmit={handleForgotPassword} className="space-y-5">
                <div>
                  <h2 className="mb-1 text-lg font-semibold text-foreground">Recuperar contraseña</h2>
                  <p className="text-sm text-muted-foreground">Ingresa tu email para recibir un enlace de recuperación.</p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="forgot-email" className="text-sm font-medium text-foreground">
                    Correo electrónico
                  </Label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="forgot-email"
                      type="email"
                      placeholder="tu@correo.com"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      required
                      className="h-12 border-border bg-background/80 pl-11 text-sm focus-visible:ring-primary"
                    />
                  </div>
                </div>
                <Button
                  type="submit"
                  className="h-12 w-full bg-brand-gradient text-sm font-semibold uppercase tracking-wider text-white hover:opacity-90 hover:brand-glow transition-all"
                  disabled={loading}
                >
                  {loading ? 'Enviando...' : 'Enviar enlace'}
                </Button>
                <button
                  type="button"
                  className="block w-full text-center text-sm text-muted-foreground hover:text-foreground hover:underline"
                  onClick={() => setShowForgotPassword(false)}
                >
                  Volver al login
                </button>
              </form>
            )
          ) : (
            <form onSubmit={handleSignIn} className="space-y-5">
              <div className="space-y-2">
                <Label htmlFor="signin-email" className="text-sm font-medium text-foreground">
                  Correo electrónico
                </Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="signin-email"
                    type="email"
                    placeholder="tu@correo.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="h-12 border-border bg-background/80 pl-11 text-sm focus-visible:ring-primary"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="signin-password" className="text-sm font-medium text-foreground">
                  Contraseña
                </Label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    id="signin-password"
                    type="password"
                    placeholder="••••••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="h-12 border-border bg-background/80 pl-11 text-sm focus-visible:ring-primary"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowForgotPassword(true)}
                  className="text-xs font-medium text-secondary hover:underline"
                >
                  ¿Olvidaste tu contraseña?
                </button>
              </div>

              <Button
                type="submit"
                className="h-12 w-full bg-brand-gradient text-sm font-semibold uppercase tracking-wider text-white shadow-lg transition-all hover:opacity-90 hover:brand-glow"
                disabled={loading}
              >
                {loading ? 'Ingresando...' : 'Iniciar sesión'}
              </Button>
            </form>
          )}
        </div>

        <p className="mt-8 text-center text-xs text-muted-foreground">
          © {new Date().getFullYear()} Core by VA — Plataforma de embajadores
        </p>
      </div>
    </div>
  );
};

export default Auth;
