-- Community Outcome — Pro Studio Operational Suites Migration & RLS
-- Covers: pro_matching_rules, pro_dispute_sla_items, pro_exports
-- NOTE: File written for production Supabase deployment; NOT yet executed against a live DB in this runtime.

CREATE TABLE IF NOT EXISTS public.pro_matching_rules (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  min_score INTEGER NOT NULL DEFAULT 40 CHECK (min_score BETWEEN 10 AND 100),
  required_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  preferred_help_types JSONB NOT NULL DEFAULT '[]'::jsonb,
  auto_prioritize_urgent BOOLEAN NOT NULL DEFAULT TRUE,
  max_suggestions INTEGER NOT NULL DEFAULT 10 CHECK (max_suggestions BETWEEN 1 AND 50),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pro_matching_rules_community ON public.pro_matching_rules(community_id, active);

CREATE TABLE IF NOT EXISTS public.pro_dispute_sla_items (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('contribution_dispute', 'exchange_dispute', 'manual')),
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'normal' CHECK (severity IN ('normal', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'escalated', 'resolved')),
  sla_hours INTEGER NOT NULL DEFAULT 48 CHECK (sla_hours BETWEEN 1 AND 720),
  due_at TIMESTAMPTZ NOT NULL,
  assigned_reviewer_id TEXT,
  resolution_note TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  history JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_pro_dispute_sla_community_due ON public.pro_dispute_sla_items(community_id, status, due_at);

CREATE TABLE IF NOT EXISTS public.pro_exports (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  export_type TEXT NOT NULL CHECK (export_type IN ('trustgraph', 'audit_compliance')),
  format TEXT NOT NULL CHECK (format IN ('json', 'csv')),
  record_count INTEGER NOT NULL DEFAULT 0,
  checksum_sha256 TEXT NOT NULL,
  filters JSONB,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pro_exports_community ON public.pro_exports(community_id, created_at DESC);

ALTER TABLE public.pro_matching_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pro_dispute_sla_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pro_exports ENABLE ROW LEVEL SECURITY;

-- Service-role server routes enforce RBAC + Pro/Trial entitlement strictly; deny direct anon/authenticated writes.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'pro_matching_rules' AND policyname = 'pro_matching_rules_service_only') THEN
    CREATE POLICY pro_matching_rules_service_only ON public.pro_matching_rules FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'pro_dispute_sla_items' AND policyname = 'pro_dispute_sla_items_service_only') THEN
    CREATE POLICY pro_dispute_sla_items_service_only ON public.pro_dispute_sla_items FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'pro_exports' AND policyname = 'pro_exports_service_only') THEN
    CREATE POLICY pro_exports_service_only ON public.pro_exports FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
  END IF;
END $$;

GRANT ALL ON public.pro_matching_rules TO service_role;
GRANT ALL ON public.pro_dispute_sla_items TO service_role;
GRANT ALL ON public.pro_exports TO service_role;
