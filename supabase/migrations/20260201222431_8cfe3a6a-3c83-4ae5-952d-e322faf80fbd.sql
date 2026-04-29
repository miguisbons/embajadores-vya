-- Add column to store original GHL location IDs for resellers before pausing
-- This allows us to restore their access when reactivated
ALTER TABLE public.profiles 
ADD COLUMN original_location_ids text[] DEFAULT NULL;