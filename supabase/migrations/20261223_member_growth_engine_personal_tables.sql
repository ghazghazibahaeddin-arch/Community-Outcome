-- Community OS — Member Growth Engine Optional Relational Schema Alignment
-- NOTE: personalGoals & savedItems already persist automatically via app_state_kv (full_db_snapshot_v1).
-- Run this idempotent migration in Supabase SQL Editor if you also want dedicated relational tables
-- and extended portfolio_items columns for direct SQL queries and reporting.

CREATE TABLE IF NOT EXISTS public.personal_goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  target_date TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active',
  progress_pct INTEGER NOT NULL DEFAULT 0,
  steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  evidence_url TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_personal_goals_user_id ON public.personal_goals(user_id);

CREATE TABLE IF NOT EXISTS public.saved_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  community_id TEXT,
  title TEXT NOT NULL,
  url TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, item_type, item_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_items_user_id ON public.saved_items(user_id);

ALTER TABLE public.portfolio_items
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'personal_entry',
  ADD COLUMN IF NOT EXISTS category TEXT DEFAULT 'project',
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS evidence_url TEXT,
  ADD COLUMN IF NOT EXISTS entry_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS notification_preferences JSONB;

-- Restrict direct browser access; server service_role handles authorization.
ALTER TABLE public.personal_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_items ENABLE ROW LEVEL SECURITY;

GRANT ALL ON TABLE public.personal_goals TO service_role;
GRANT ALL ON TABLE public.saved_items TO service_role;
REVOKE ALL ON TABLE public.personal_goals FROM anon, authenticated;
REVOKE ALL ON TABLE public.saved_items FROM anon, authenticated;
