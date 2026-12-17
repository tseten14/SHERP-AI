CREATE TABLE public.routing_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  weights JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.routing_profiles TO authenticated;
GRANT ALL ON public.routing_profiles TO service_role;

ALTER TABLE public.routing_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Read own routing profiles"
ON public.routing_profiles FOR SELECT TO authenticated
USING (auth.uid() = user_id);

CREATE POLICY "Save own routing profiles"
ON public.routing_profiles FOR INSERT TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Update own routing profiles"
ON public.routing_profiles FOR UPDATE TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Delete own routing profiles"
ON public.routing_profiles FOR DELETE TO authenticated
USING (auth.uid() = user_id);

CREATE INDEX routing_profiles_user_created_idx
ON public.routing_profiles (user_id, created_at DESC);