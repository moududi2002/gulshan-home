-- Least-privilege role for the running app (security skill: "app connects with a non-owner role").
-- Run once per database as a superuser (creating roles needs CREATEROLE), after migrations:
--   psql "<superuser url>/gulshan_home" -v app_password="'<strong password>'" -v owner_role=gh_owner \
--        -f scripts/db/app-role.sql
-- owner_role is the role that runs migrations (MIGRATION_DATABASE_URL).
-- The app role can read and write rows but cannot change tables, drop triggers or run DDL.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gh_app') THEN
    CREATE ROLE gh_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END
$$;

ALTER ROLE gh_app PASSWORD :app_password;

REVOKE ALL ON SCHEMA public FROM gh_app;
GRANT USAGE ON SCHEMA public TO gh_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO gh_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO gh_app;

-- Tables created by future migrations (run as owner_role) get the same grants.
ALTER DEFAULT PRIVILEGES FOR ROLE :owner_role IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO gh_app;
ALTER DEFAULT PRIVILEGES FOR ROLE :owner_role IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO gh_app;
