-- The runtime role of api and worker: not a superuser, reads and writes this repository's tables,
-- owns pg-boss's schema, and may only SELECT from odds_collector
-- (docs/adr/011-odds-collector-ingestion.md, "Reading it here"). Migrations keep the superuser.
--
-- Run as the role that runs migrations (it owns the tables, and the default privileges below
-- cover the tables its later migrations create), in the app's database. Safe to run again.
--   psql "<superuser URL>" -v app_password=... [-v app_role=smartbet_app] \
--     [-v collector_role=<odds-collector's role>] -f infra/db/runtime-role.sql
-- collector_role makes tables the collector adds later readable too; without it, run this again
-- after the collector changes its tables. Local: `pnpm db:runtime-role`; dev: infra/dev/runtime-role.sh.
\set ON_ERROR_STOP on

\if :{?app_password}
\else
DO $$ BEGIN RAISE EXCEPTION 'set the password: psql -v app_password=...'; END $$;
\endif
\if :{?app_role}
\else
\set app_role smartbet_app
\endif

BEGIN;

SELECT NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'app_role') AS create_role \gset
\if :create_role
CREATE ROLE :"app_role";
\endif
ALTER ROLE :"app_role" WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  PASSWORD :'app_password';

GRANT CONNECT ON DATABASE :"DBNAME" TO :"app_role";

-- This repository's tables, now and as later migrations add them.
GRANT USAGE ON SCHEMA public TO :"app_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO :"app_role";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO :"app_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app_role";
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO :"app_role";
-- Migration history is the migrating role's alone.
SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS has_migrations \gset
\if :has_migrations
REVOKE ALL ON TABLE public._prisma_migrations FROM :"app_role";
\endif

-- pg-boss upgrades its own schema when the worker starts, so the worker's role owns it. Creating
-- the schema would need CREATE on the database, so pg-boss must have created it once already.
SELECT to_regnamespace('pgboss') IS NOT NULL AS has_pgboss \gset
\if :has_pgboss
ALTER SCHEMA pgboss OWNER TO :"app_role";
-- Sequences that belong to a table change owner with it.
SELECT format('ALTER %s pgboss.%I OWNER TO %I',
         CASE c.relkind WHEN 'S' THEN 'SEQUENCE' WHEN 'v' THEN 'VIEW' ELSE 'TABLE' END,
         c.relname, :'app_role')
FROM pg_class c
WHERE c.relnamespace = 'pgboss'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'S')
  AND (c.relkind <> 'S' OR NOT EXISTS (
    SELECT FROM pg_depend d
    WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype IN ('a', 'i')
  )) \gexec
SELECT format('ALTER ROUTINE %s OWNER TO %I', p.oid::regprocedure, :'app_role')
FROM pg_proc p WHERE p.pronamespace = 'pgboss'::regnamespace \gexec
SELECT format('ALTER TYPE pgboss.%I OWNER TO %I', t.typname, :'app_role')
FROM pg_type t
WHERE t.typnamespace = 'pgboss'::regnamespace AND t.typtype IN ('e', 'd')
  AND t.typowner <> (SELECT oid FROM pg_roles WHERE rolname = :'app_role') \gexec
\else
DO $$ BEGIN RAISE EXCEPTION 'no pgboss schema: start the worker once as the migration role'; END $$;
\endif

-- odds-collector's data: read-only. Its queue schema, odds_collector_jobs, stays closed.
SELECT to_regnamespace('odds_collector') IS NOT NULL AS has_collector \gset
\if :has_collector
GRANT USAGE ON SCHEMA odds_collector TO :"app_role";
GRANT SELECT ON ALL TABLES IN SCHEMA odds_collector TO :"app_role";
\if :{?collector_role}
ALTER DEFAULT PRIVILEGES FOR ROLE :"collector_role" IN SCHEMA odds_collector
  GRANT SELECT ON TABLES TO :"app_role";
\endif
\else
\warn 'odds_collector does not exist yet: run this again after odds-collector has created it'
\endif

COMMIT;
