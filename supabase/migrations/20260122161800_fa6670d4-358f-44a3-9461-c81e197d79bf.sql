-- Create table to store GHL OAuth tokens
CREATE TABLE public.ghl_oauth_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    access_token TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    location_id TEXT,
    company_id TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    UNIQUE(user_id)
);

-- Create table to store created sub-accounts history
CREATE TABLE public.ghl_subaccounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    ghl_location_id TEXT NOT NULL,
    business_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    address TEXT,
    city TEXT,
    state TEXT,
    country TEXT DEFAULT 'US',
    timezone TEXT DEFAULT 'America/New_York',
    status TEXT DEFAULT 'active',
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.ghl_oauth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ghl_subaccounts ENABLE ROW LEVEL SECURITY;

-- RLS policies for ghl_oauth_tokens
CREATE POLICY "Users can view their own tokens"
ON public.ghl_oauth_tokens FOR SELECT
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own tokens"
ON public.ghl_oauth_tokens FOR INSERT
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own tokens"
ON public.ghl_oauth_tokens FOR UPDATE
USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own tokens"
ON public.ghl_oauth_tokens FOR DELETE
USING (auth.uid() = user_id);

-- RLS policies for ghl_subaccounts
CREATE POLICY "Users can view their own subaccounts"
ON public.ghl_subaccounts FOR SELECT
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own subaccounts"
ON public.ghl_subaccounts FOR INSERT
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own subaccounts"
ON public.ghl_subaccounts FOR UPDATE
USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own subaccounts"
ON public.ghl_subaccounts FOR DELETE
USING (auth.uid() = user_id);

-- Function to update updated_at timestamp
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- Triggers for auto-updating updated_at
CREATE TRIGGER update_ghl_oauth_tokens_updated_at
BEFORE UPDATE ON public.ghl_oauth_tokens
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_ghl_subaccounts_updated_at
BEFORE UPDATE ON public.ghl_subaccounts
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();