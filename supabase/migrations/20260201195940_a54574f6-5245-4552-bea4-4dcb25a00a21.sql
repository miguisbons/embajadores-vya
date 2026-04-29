-- Add status column to profiles table for pausing/activating users
ALTER TABLE public.profiles 
ADD COLUMN IF NOT EXISTS status text DEFAULT 'active' CHECK (status IN ('active', 'paused'));

-- Add comment for documentation
COMMENT ON COLUMN public.profiles.status IS 'User account status: active or paused';