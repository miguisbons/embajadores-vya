import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";

type UserRole = "owner" | "logo_admin" | "reseller" | "user" | null;

export function useUserRole() {
  const [role, setRole] = useState<UserRole>(null);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const lastCheckedUserId = useRef<string | null>(null);

  const checkRole = useCallback(async (forceCheck = false) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setRole(null);
        setUserId(null);
        lastCheckedUserId.current = null;
        setLoading(false);
        return;
      }

      // Skip if we already checked this user
      if (!forceCheck && lastCheckedUserId.current === user.id) {
        setLoading(false);
        return;
      }

      setUserId(user.id);
      lastCheckedUserId.current = user.id;

      const { data: roles, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id);

      if (error) {
        console.error("Error fetching role:", error);
        setRole("user");
      } else if (roles && roles.length > 0) {
        const isOwner = roles.some((r) => r.role === "owner");
        const isLogoAdmin = roles.some((r) => r.role === "logo_admin");
        const isReseller = roles.some((r) => r.role === "reseller");
        
        if (isOwner) {
          setRole("owner");
        } else if (isLogoAdmin) {
          setRole("logo_admin");
        } else if (isReseller) {
          setRole("reseller");
        } else {
          setRole("user");
        }
      } else {
        setRole("user");
      }
    } catch (error) {
      console.error("Error checking role:", error);
      setRole("user");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    checkRole();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      // Only re-check on actual auth changes, not token refreshes
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') {
        checkRole(true);
      }
    });

    return () => subscription.unsubscribe();
  }, [checkRole]);

  return {
    role,
    isOwner: role === "owner",
    isLogoAdmin: role === "logo_admin",
    isReseller: role === "reseller",
    isUser: role === "user",
    loading,
    userId,
  };
}
