export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      ghl_oauth_tokens: {
        Row: {
          access_token: string
          company_id: string | null
          created_at: string
          expires_at: string
          id: string
          location_id: string | null
          refresh_token: string
          updated_at: string
          user_id: string
        }
        Insert: {
          access_token: string
          company_id?: string | null
          created_at?: string
          expires_at: string
          id?: string
          location_id?: string | null
          refresh_token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          access_token?: string
          company_id?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          location_id?: string | null
          refresh_token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ghl_subaccounts: {
        Row: {
          address: string | null
          business_name: string
          city: string | null
          country: string | null
          created_at: string
          custom_logo_height: number | null
          custom_logo_url: string | null
          email: string
          end_user_email: string | null
          end_user_ghl_id: string | null
          ghl_location_id: string
          id: string
          phone: string | null
          saas_enabled: boolean
          state: string | null
          status: string | null
          timezone: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          address?: string | null
          business_name: string
          city?: string | null
          country?: string | null
          created_at?: string
          custom_logo_height?: number | null
          custom_logo_url?: string | null
          email: string
          end_user_email?: string | null
          end_user_ghl_id?: string | null
          ghl_location_id: string
          id?: string
          phone?: string | null
          saas_enabled?: boolean
          state?: string | null
          status?: string | null
          timezone?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          address?: string | null
          business_name?: string
          city?: string | null
          country?: string | null
          created_at?: string
          custom_logo_height?: number | null
          custom_logo_url?: string | null
          email?: string
          end_user_email?: string | null
          end_user_ghl_id?: string | null
          ghl_location_id?: string
          id?: string
          phone?: string | null
          saas_enabled?: boolean
          state?: string | null
          status?: string | null
          timezone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      hotmart_webhook_logs: {
        Row: {
          action_taken: string
          buyer_email: string | null
          buyer_name: string | null
          created_at: string
          error_details: string | null
          event_type: string
          hotmart_transaction_id: string | null
          id: string
          location_id: string | null
          payload: Json | null
          product_name: string | null
        }
        Insert: {
          action_taken?: string
          buyer_email?: string | null
          buyer_name?: string | null
          created_at?: string
          error_details?: string | null
          event_type: string
          hotmart_transaction_id?: string | null
          id?: string
          location_id?: string | null
          payload?: Json | null
          product_name?: string | null
        }
        Update: {
          action_taken?: string
          buyer_email?: string | null
          buyer_name?: string | null
          created_at?: string
          error_details?: string | null
          event_type?: string
          hotmart_transaction_id?: string | null
          id?: string
          location_id?: string | null
          payload?: Json | null
          product_name?: string | null
        }
        Relationships: []
      }
      logo_change_requests: {
        Row: {
          created_at: string
          ghl_location_id: string
          id: string
          rejection_reason: string | null
          requested_by: string
          requested_logo_height: number | null
          requested_logo_url: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          subaccount_id: string
          subaccount_name: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          ghl_location_id: string
          id?: string
          rejection_reason?: string | null
          requested_by: string
          requested_logo_height?: number | null
          requested_logo_url: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          subaccount_id: string
          subaccount_name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          ghl_location_id?: string
          id?: string
          rejection_reason?: string | null
          requested_by?: string
          requested_logo_height?: number | null
          requested_logo_url?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          subaccount_id?: string
          subaccount_name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "logo_change_requests_subaccount_id_fkey"
            columns: ["subaccount_id"]
            isOneToOne: false
            referencedRelation: "ghl_subaccounts"
            referencedColumns: ["id"]
          },
        ]
      }
      owner_notifications: {
        Row: {
          created_at: string | null
          id: string
          message: string
          metadata: Json | null
          read: boolean | null
          title: string
          type: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          message: string
          metadata?: Json | null
          read?: boolean | null
          title: string
          type: string
        }
        Update: {
          created_at?: string | null
          id?: string
          message?: string
          metadata?: Json | null
          read?: boolean | null
          title?: string
          type?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          first_name: string
          ghl_user_id: string | null
          id: string
          last_name: string
          original_location_ids: string[] | null
          phone: string | null
          status: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          email: string
          first_name: string
          ghl_user_id?: string | null
          id?: string
          last_name: string
          original_location_ids?: string[] | null
          phone?: string | null
          status?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string
          first_name?: string
          ghl_user_id?: string | null
          id?: string
          last_name?: string
          original_location_ids?: string[] | null
          phone?: string | null
          status?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      saas_activation_attempts: {
        Row: {
          attempt_count: number | null
          created_at: string
          error_message: string | null
          ghl_endpoint: string | null
          ghl_location_id: string
          http_method: string | null
          http_status: number | null
          id: string
          response_snippet: string | null
          source: string
          subaccount_id: string | null
          success: boolean
          triggered_by: string | null
        }
        Insert: {
          attempt_count?: number | null
          created_at?: string
          error_message?: string | null
          ghl_endpoint?: string | null
          ghl_location_id: string
          http_method?: string | null
          http_status?: number | null
          id?: string
          response_snippet?: string | null
          source?: string
          subaccount_id?: string | null
          success?: boolean
          triggered_by?: string | null
        }
        Update: {
          attempt_count?: number | null
          created_at?: string
          error_message?: string | null
          ghl_endpoint?: string | null
          ghl_location_id?: string
          http_method?: string | null
          http_status?: number | null
          id?: string
          response_snippet?: string | null
          source?: string
          subaccount_id?: string | null
          success?: boolean
          triggered_by?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_logo_admin: { Args: never; Returns: boolean }
      is_owner: { Args: never; Returns: boolean }
      is_reseller: { Args: never; Returns: boolean }
    }
    Enums: {
      app_role: "owner" | "user" | "reseller" | "logo_admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["owner", "user", "reseller", "logo_admin"],
    },
  },
} as const
