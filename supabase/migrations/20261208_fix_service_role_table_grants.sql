-- Community OS — Authoritative Service Role Table, Sequence & Function Grants
-- Fixes PostgreSQL 42501 "permission denied for table users / app_state_kv" errors
-- while keeping anon and authenticated roles strictly revoked under RLS.

-- 1. Ensure service_role has schema usage and full access on all existing public tables, sequences & functions
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

-- 2. Keep anon and authenticated roles strictly blocked from direct table access
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

-- 3. Ensure future tables/sequences/functions created by postgres automatically grant privileges to service_role
DO $$
BEGIN
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT ALL ON TABLES TO service_role;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT ALL ON SEQUENCES TO service_role;
  ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT EXECUTE ON FUNCTIONS TO service_role;
EXCEPTION
  WHEN insufficient_privilege THEN
    NULL;
END $$;

-- 4. Add idempotent service_role full-access RLS policies to every RLS-enabled table in schema public
DO $$
DECLARE
  r RECORD;
  v_policy_name TEXT;
BEGIN
  FOR r IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND rowsecurity = TRUE
  LOOP
    v_policy_name := 'service_role_full_' || r.tablename;
    IF NOT EXISTS (
      SELECT 1
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = r.tablename
        AND (
          policyname = v_policy_name
          OR 'service_role' = ANY(roles)
        )
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
        v_policy_name,
        r.tablename
      );
    END IF;
  END LOOP;
END $$;
