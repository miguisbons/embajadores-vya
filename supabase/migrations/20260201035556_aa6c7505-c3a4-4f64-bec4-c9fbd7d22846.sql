-- Phase 1a: Add reseller role to enum (must be committed before use)
ALTER TYPE app_role ADD VALUE IF NOT EXISTS 'reseller';

-- Add ghl_user_id column to profiles
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS ghl_user_id TEXT;

-- Add end user columns to ghl_subaccounts
ALTER TABLE ghl_subaccounts 
ADD COLUMN IF NOT EXISTS end_user_email TEXT,
ADD COLUMN IF NOT EXISTS end_user_ghl_id TEXT;

-- Create owner_notifications table
CREATE TABLE IF NOT EXISTS public.owner_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata JSONB DEFAULT '{}',
  read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Enable RLS on owner_notifications
ALTER TABLE public.owner_notifications ENABLE ROW LEVEL SECURITY;

-- Only owners can view notifications
CREATE POLICY "Owners can view all notifications"
ON public.owner_notifications
FOR SELECT
USING (is_owner());

-- Only owners can update notifications (mark as read)
CREATE POLICY "Owners can update notifications"
ON public.owner_notifications
FOR UPDATE
USING (is_owner());

-- Add policy for owners to view ALL subaccounts
CREATE POLICY "Owners can view all subaccounts"
ON public.ghl_subaccounts
FOR SELECT
USING (is_owner());