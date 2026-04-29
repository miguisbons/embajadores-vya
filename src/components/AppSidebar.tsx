import { Building2, Users, Link2, LogOut, Image as ImageIcon } from "lucide-react";
import { NavLink } from "@/components/NavLink";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useUserRole } from "@/hooks/useUserRole";
import vackstagesLogo from "@/assets/vackstages-logo.png";
import { CoreByVA } from "@/components/CoreByVA";

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarFooter,
  SidebarHeader,
} from "@/components/ui/sidebar";

const ownerMenuItems = [
  { title: "Subcuentas", url: "/dashboard", icon: Building2 },
  { title: "Embajadores", url: "/dashboard/users", icon: Users },
  { title: "Conexión", url: "/dashboard/connection", icon: Link2 },
  
  { title: "Logos", url: "/dashboard/admin-tools", icon: ImageIcon },
];

const resellerMenuItems = [
  { title: "Mis Subcuentas", url: "/dashboard", icon: Building2 },
];

const userMenuItems = [
  { title: "Mis Subcuentas", url: "/dashboard", icon: Building2 },
];

interface AppSidebarProps {
  userEmail?: string;
  isConnected?: boolean;
}

export function AppSidebar({ userEmail, isConnected = false }: AppSidebarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const currentPath = location.pathname;
  const { isOwner, isReseller, loading: roleLoading } = useUserRole();

  const isActive = (path: string) => {
    if (path === "/dashboard") {
      return currentPath === "/dashboard";
    }
    return currentPath.startsWith(path);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/auth");
  };

  // Determine which menu items to show based on role and connection status
  const getAvailableMenuItems = () => {
    if (roleLoading) return [];
    
    if (isOwner) {
      return isConnected 
        ? ownerMenuItems 
        : ownerMenuItems.filter(item => item.url === "/dashboard/connection");
    } else if (isReseller) {
      return isConnected ? resellerMenuItems : [];
    } else {
      return isConnected ? userMenuItems : [];
    }
  };

  const availableMenuItems = getAvailableMenuItems();

  return (
    <Sidebar collapsible="icon" className="border-r border-sidebar-border bg-sidebar">
      <SidebarHeader className="border-b border-sidebar-border p-4">
        <div className="flex items-center gap-3">
          <div className="relative shrink-0">
            <div className="absolute inset-0 rounded-lg bg-primary/20 blur-md" />
            <img
              src={vackstagesLogo}
              alt="Core by VA"
              className="relative h-10 w-10 object-contain transition-all group-data-[collapsible=icon]:h-8 group-data-[collapsible=icon]:w-8"
            />
          </div>
          <div className="group-data-[collapsible=icon]:hidden">
            <CoreByVA size="sm" showLogo={false} />
            <p className="mt-0.5 text-[10px] uppercase tracking-widest text-sidebar-foreground/40">
              Plataforma
            </p>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent className="px-2 py-4">
        <SidebarGroup>
          <SidebarGroupLabel className="mb-2 flex items-center gap-2 px-2 text-xs font-semibold uppercase tracking-wider text-sidebar-foreground/50">
            <span className="group-data-[collapsible=icon]:hidden">
              {isOwner ? "Panel del Propietario" : isReseller ? "Mi Panel" : "Menú Principal"}
            </span>
          </SidebarGroupLabel>

          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              {availableMenuItems.map((item) => {
                const active = isActive(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      tooltip={item.title}
                      className="group/item relative mb-0.5 h-11 overflow-hidden rounded-lg px-3 transition-all duration-200 hover:bg-sidebar-accent hover:translate-x-0.5 data-[active=true]:bg-gradient-to-r data-[active=true]:from-primary/20 data-[active=true]:to-primary/5 data-[active=true]:text-sidebar-primary-foreground data-[active=true]:shadow-[inset_2px_0_0_0_hsl(var(--primary))]"
                    >
                      <NavLink
                        to={item.url}
                        end={item.url === "/dashboard"}
                        className="flex items-center gap-3"
                        activeClassName=""
                      >
                        <item.icon className={`h-5 w-5 shrink-0 transition-colors ${active ? "text-primary" : "text-sidebar-foreground/70 group-hover/item:text-sidebar-foreground"}`} />
                        <span className={`font-medium group-data-[collapsible=icon]:hidden ${active ? "text-sidebar-foreground" : "text-sidebar-foreground/80"}`}>
                          {item.title}
                        </span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {isOwner && (
          <SidebarGroup className="mt-4 group-data-[collapsible=icon]:hidden">
            <div className="mx-2 rounded-lg border border-sidebar-border/60 bg-sidebar-accent/30 p-3">
              <div className="flex items-center gap-2">
                <div className={`h-2 w-2 rounded-full ${isConnected ? "bg-emerald-500 shadow-[0_0_8px_hsl(var(--primary))]" : "bg-amber-500"} animate-pulse`} />
                <span className="text-xs font-medium text-sidebar-foreground/80">
                  {isConnected ? "GHL Conectado" : "GHL Desconectado"}
                </span>
              </div>
            </div>
          </SidebarGroup>
        )}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border p-3">
        <div className="flex flex-col gap-2">
          {userEmail && (
            <div className="rounded-lg bg-sidebar-accent/50 px-3 py-2 group-data-[collapsible=icon]:hidden">
              <span className="block text-[10px] uppercase tracking-wider text-sidebar-foreground/50">
                Sesión
              </span>
              <span className="block truncate text-xs font-medium text-sidebar-foreground/80">
                {userEmail}
              </span>
            </div>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={handleLogout}
            className="w-full justify-start gap-3 text-sidebar-foreground/70 transition-colors hover:bg-destructive/10 hover:text-destructive"
          >
            <LogOut className="h-4 w-4" />
            <span className="group-data-[collapsible=icon]:hidden">Cerrar sesión</span>
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
