import { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { SidebarProvider, SidebarTrigger, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { ThemeToggle } from "@/components/ThemeToggle";

interface DashboardLayoutProps {
  children: React.ReactNode;
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isConnected, setIsConnected] = useState<boolean | null>(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    let isMounted = true;

    const checkUserStatus = async (userId: string) => {
      try {
        const { data: profile } = await supabase
          .from('profiles')
          .select('status')
          .eq('user_id', userId)
          .single();
        
        if (profile?.status === 'paused') {
          await supabase.auth.signOut();
          navigate("/auth?paused=true");
          return false;
        }
        return true;
      } catch {
        return true; // If profile check fails, allow access
      }
    };

    // Listener for ONGOING auth changes (does NOT control loading)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (!isMounted) return;
        
        if (!session) {
          setUser(null);
          navigate("/auth");
          return;
        }
        
        setUser(session.user);
        
        // Fire and forget - don't await, don't set loading
        if (session?.user) {
          checkUserStatus(session.user.id);
        }
      }
    );

    // INITIAL load (controls loading state)
    const initializeAuth = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!isMounted) return;

        if (!session) {
          navigate("/auth");
          return;
        }

        setUser(session.user);

        // Check user status BEFORE setting loading false
        const isActive = await checkUserStatus(session.user.id);
        if (!isActive) return;

      } finally {
        if (isMounted) setLoading(false);
      }
    };

    initializeAuth();

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [navigate]);

  // Check GHL connection status
  useEffect(() => {
    const checkConnection = async () => {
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
    };

    if (user) {
      checkConnection();
    }
  }, [user]);

  // Redirect to connection page if not connected
  useEffect(() => {
    if (isConnected === false && location.pathname !== "/dashboard/connection") {
      navigate("/dashboard/connection");
    }
  }, [isConnected, location.pathname, navigate]);

  // Safety timeout to prevent infinite loading
  useEffect(() => {
    if (!loading) return;
    
    const timeout = setTimeout(() => {
      console.warn('DashboardLayout: Loading timeout reached');
      setLoading(false);
    }, 10000);

    return () => clearTimeout(timeout);
  }, [loading]);

  // Refresh GHL connection when tab becomes visible
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible' && user) {
        try {
          const response = await fetch(
            `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/check-connection`
          );
          const data = await response.json();
          setIsConnected(data.connected || false);
        } catch (error) {
          console.error("Error refreshing connection:", error);
        }
      }
    };
    
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [user]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-sidebar">
        <div className="flex flex-col items-center gap-4">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-sidebar-foreground/20 border-t-sidebar-primary" />
          <span className="text-sm text-sidebar-foreground/60">Cargando...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return null; // Will redirect to auth
  }

  return (
    <SidebarProvider defaultOpen={true}>
      <div className="flex min-h-screen w-full bg-background">
        <AppSidebar userEmail={user.email} isConnected={isConnected ?? false} />
        <SidebarInset className="flex flex-1 flex-col">
          <header className="flex h-14 items-center gap-2 border-b border-border bg-card/80 backdrop-blur px-3 sm:px-4">
            <SidebarTrigger className="text-foreground hover:bg-accent hover:text-accent-foreground" />
            <div className="flex-1" />
            <ThemeToggle />
            <span className="hidden text-xs text-muted-foreground sm:block">{user.email}</span>
          </header>
          <main className="flex-1 bg-background p-3 sm:p-6">
            <div className="mx-auto max-w-7xl">
              {children}
            </div>
          </main>
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}
