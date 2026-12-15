-- Cross-account helpers (person_busy, expire_stale, membership_lookup) must see every tenant.
-- On managed PostgreSQL the database owner is not a superuser, so row level security, which
-- is forced on every table, would hide other tenants from these functions.
-- They now run as strop_definer: a role that cannot log in, with policies that let it read
-- and expire bookings across tenants and nothing else.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'strop_definer') THEN
    CREATE ROLE strop_definer NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;

-- The migration runner may hand functions to this role (SET) but does not take on its
-- cross-tenant read access (INHERIT FALSE).
DO $$ BEGIN
  EXECUTE format('GRANT strop_definer TO %I WITH INHERIT FALSE, SET TRUE', current_user);
END $$;

GRANT USAGE ON SCHEMA public TO strop_definer;
GRANT SELECT, UPDATE ON appointment TO strop_definer;
GRANT SELECT ON membership TO strop_definer;
GRANT INSERT ON audit_log TO strop_definer;
GRANT USAGE ON SEQUENCE audit_log_id_seq TO strop_definer;

CREATE POLICY definer_bookings ON appointment TO strop_definer USING (true) WITH CHECK (true);
CREATE POLICY definer_memberships ON membership FOR SELECT TO strop_definer USING (true);
CREATE POLICY definer_audit ON audit_log FOR INSERT TO strop_definer WITH CHECK (true);

-- A new owner needs CREATE on the schema for the hand-over; it is taken back right after.
GRANT CREATE ON SCHEMA public TO strop_definer;
ALTER FUNCTION person_busy(uuid, timestamptz, timestamptz) OWNER TO strop_definer;
ALTER FUNCTION expire_stale(uuid) OWNER TO strop_definer;
ALTER FUNCTION membership_lookup(uuid) OWNER TO strop_definer;
REVOKE CREATE ON SCHEMA public FROM strop_definer;

-- Tables added by later migrations are usable by the API without a grant in each file.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO strop_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO strop_app;
