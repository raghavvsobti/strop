-- Strop core schema. Runs as the database owner. The API connects as strop_app,
-- which is not the owner and has no BYPASSRLS, so row level security always applies.
-- strop_app is created without a login; the migration runner sets its password
-- from DATABASE_APP_PASSWORD, so no password ever lives in this file.

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS citext;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'strop_app') THEN
    CREATE ROLE strop_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;

-- Current tenant and user for this transaction, set by the API with set_config(..., true).
CREATE FUNCTION app_tenant() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

-- ---------------------------------------------------------------- platform

CREATE TABLE plan (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL UNIQUE,
  limits      jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE tenant (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind             text NOT NULL CHECK (kind IN ('salon', 'solo')),
  name             text NOT NULL,
  slug             citext NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  plan_id          uuid REFERENCES plan(id),
  currency         char(3) NOT NULL DEFAULT 'USD',
  theme            jsonb NOT NULL DEFAULT '{"base":"ink"}',
  slot_rules       jsonb NOT NULL DEFAULT '{"stepMin":15,"leadTimeMin":30,"windowDays":60}',
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_user (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone              text UNIQUE CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  email              citext UNIQUE,
  name               text NOT NULL DEFAULT '',
  phone_verified_at  timestamptz,
  is_platform_owner  boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE otp_challenge (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone       text NOT NULL,
  code_hash   text NOT NULL,
  attempts    int NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
CREATE INDEX ON otp_challenge (phone, expires_at DESC);

CREATE TABLE refresh_token (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz
);

-- ---------------------------------------------------------------- tenant data

CREATE TABLE membership (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('owner', 'admin', 'barber')),
  grants     jsonb NOT NULL DEFAULT '{}',
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'removed')),
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE branch (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name       text NOT NULL,
  timezone   text NOT NULL,
  address    text NOT NULL DEFAULT '',
  phone      text NOT NULL DEFAULT ''
);

CREATE TABLE opening_hours (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  branch_id  uuid NOT NULL REFERENCES branch(id) ON DELETE CASCADE,
  weekday    int NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  opens      text NOT NULL CHECK (opens ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  closes     text NOT NULL CHECK (closes ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$|^24:00$'),
  CHECK (closes > opens)
);

CREATE TABLE closure (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  branch_id  uuid NOT NULL REFERENCES branch(id) ON DELETE CASCADE,
  period     tstzrange NOT NULL,
  reason     text NOT NULL DEFAULT ''
);

CREATE TABLE staff (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  membership_id   uuid NOT NULL REFERENCES membership(id),
  user_id         uuid NOT NULL REFERENCES app_user(id),
  branch_id       uuid NOT NULL REFERENCES branch(id),
  display_name    text NOT NULL,
  bio             text NOT NULL DEFAULT '',
  commission_bps  int NOT NULL DEFAULT 6000 CHECK (commission_bps BETWEEN 0 AND 10000),
  sort            int NOT NULL DEFAULT 0,
  active          boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE shift (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  staff_id   uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  weekday    int NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  starts     text NOT NULL,
  ends       text NOT NULL,
  CHECK (ends > starts)
);

CREATE TABLE shift_override (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  staff_id   uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  date       date NOT NULL,
  starts     text,
  ends       text,
  UNIQUE (staff_id, date)
);

CREATE TABLE time_off (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  staff_id   uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  period     tstzrange NOT NULL,
  kind       text NOT NULL DEFAULT 'break' CHECK (kind IN ('break', 'leave', 'other')),
  status     text NOT NULL DEFAULT 'approved' CHECK (status IN ('requested', 'approved', 'rejected'))
);

CREATE TABLE service (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name            text NOT NULL,
  kind            text NOT NULL DEFAULT 'main' CHECK (kind IN ('main', 'addon')),
  bookable_alone  boolean NOT NULL DEFAULT true,
  duration_min    int NOT NULL CHECK (duration_min > 0),
  buffer_min      int NOT NULL DEFAULT 0 CHECK (buffer_min >= 0),
  price_minor     bigint NOT NULL CHECK (price_minor >= 0),
  sort            int NOT NULL DEFAULT 0,
  active          boolean NOT NULL DEFAULT true
);

CREATE TABLE staff_service (
  tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  staff_id    uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  service_id  uuid NOT NULL REFERENCES service(id) ON DELETE CASCADE,
  PRIMARY KEY (staff_id, service_id)
);

-- Price and duration overrides. Null staff = any barber, null place = any place.
CREATE TABLE rate (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  staff_id      uuid REFERENCES staff(id) ON DELETE CASCADE,
  service_id    uuid NOT NULL REFERENCES service(id) ON DELETE CASCADE,
  place         text CHECK (place IN ('salon', 'home')),
  price_minor   bigint NOT NULL CHECK (price_minor >= 0),
  duration_min  int CHECK (duration_min > 0),
  UNIQUE NULLS NOT DISTINCT (tenant_id, staff_id, service_id, place)
);

CREATE TABLE home_profile (
  staff_id            uuid PRIMARY KEY REFERENCES staff(id) ON DELETE CASCADE,
  tenant_id           uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  enabled             boolean NOT NULL DEFAULT false,
  base_lat            double precision NOT NULL,
  base_lng            double precision NOT NULL,
  radius_km           numeric(6,2) NOT NULL DEFAULT 10 CHECK (radius_km > 0),
  callout_fee_minor   bigint NOT NULL DEFAULT 0 CHECK (callout_fee_minor >= 0),
  min_order_minor     bigint NOT NULL DEFAULT 0 CHECK (min_order_minor >= 0),
  travel_buffer_min   int NOT NULL DEFAULT 30 CHECK (travel_buffer_min >= 0),
  auto_accept         boolean NOT NULL DEFAULT false,
  accept_within_min   int NOT NULL DEFAULT 30 CHECK (accept_within_min > 0),
  home_hours          jsonb NOT NULL DEFAULT '[]'
);

CREATE TABLE customer (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id        uuid REFERENCES app_user(id),
  name           text NOT NULL,
  phone          text,
  no_show_count  int NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE customer_address (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  customer_id  uuid NOT NULL REFERENCES customer(id) ON DELETE CASCADE,
  label        text NOT NULL DEFAULT 'Home',
  line1        text NOT NULL,
  city         text NOT NULL DEFAULT '',
  lat          double precision NOT NULL,
  lng          double precision NOT NULL,
  notes        text NOT NULL DEFAULT ''
);

CREATE TABLE appointment (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  branch_id          uuid NOT NULL REFERENCES branch(id),
  staff_id           uuid NOT NULL REFERENCES staff(id),
  -- The person, not the seat: blocks double booking across every account they work in.
  staff_user_id      uuid NOT NULL REFERENCES app_user(id),
  customer_id        uuid NOT NULL REFERENCES customer(id),
  -- Full blocked period, including cleanup buffer or travel.
  period             tstzrange NOT NULL CHECK (NOT isempty(period)),
  service_start      timestamptz NOT NULL,
  service_end        timestamptz NOT NULL,
  status             text NOT NULL CHECK (status IN
    ('held','requested','booked','checked_in','in_chair','completed','cancelled','no_show','expired','declined')),
  source             text NOT NULL CHECK (source IN ('app', 'website', 'walk_in', 'phone')),
  place              text NOT NULL DEFAULT 'salon' CHECK (place IN ('salon', 'home')),
  address_id         uuid REFERENCES customer_address(id),
  services_minor     bigint NOT NULL,
  callout_fee_minor  bigint NOT NULL DEFAULT 0,
  total_minor        bigint NOT NULL,
  fee_minor          bigint NOT NULL DEFAULT 0,
  currency           char(3) NOT NULL,
  hold_expires_at    timestamptz,
  respond_by         timestamptz,
  policy_snapshot    jsonb NOT NULL DEFAULT '{}',
  idempotency_key    text,
  created_by         uuid REFERENCES app_user(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (service_start < service_end),
  CHECK (place = 'salon' OR address_id IS NOT NULL),
  UNIQUE (tenant_id, created_by, idempotency_key),
  CONSTRAINT no_double_booking EXCLUDE USING gist (
    staff_user_id WITH =,
    period WITH &&
  ) WHERE (status IN ('held', 'requested', 'booked', 'checked_in', 'in_chair'))
);
CREATE INDEX ON appointment (tenant_id, staff_id, service_start);
CREATE INDEX ON appointment (tenant_id, customer_id, service_start DESC);
CREATE INDEX ON appointment USING gist (staff_user_id, period);

CREATE TABLE appointment_item (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  appointment_id  uuid NOT NULL REFERENCES appointment(id) ON DELETE CASCADE,
  service_id      uuid NOT NULL REFERENCES service(id),
  name            text NOT NULL,
  price_minor     bigint NOT NULL,
  duration_min    int NOT NULL
);

CREATE TABLE payment (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  appointment_id  uuid NOT NULL REFERENCES appointment(id),
  amount_minor    bigint NOT NULL CHECK (amount_minor >= 0),
  tip_minor       bigint NOT NULL DEFAULT 0 CHECK (tip_minor >= 0),
  method          text NOT NULL CHECK (method IN ('cash', 'card', 'transfer', 'other')),
  collected_by    text NOT NULL CHECK (collected_by IN ('salon', 'barber')),
  salon_minor     bigint NOT NULL,
  barber_minor    bigint NOT NULL,
  received_by     uuid REFERENCES app_user(id),
  received_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (appointment_id)
);

CREATE TABLE ledger_entry (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  staff_id        uuid NOT NULL REFERENCES staff(id),
  appointment_id  uuid REFERENCES appointment(id),
  direction       text NOT NULL CHECK (direction IN ('salon_owes_barber', 'barber_owes_salon')),
  amount_minor    bigint NOT NULL CHECK (amount_minor > 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  settled_at      timestamptz
);

CREATE TABLE review (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  appointment_id  uuid NOT NULL UNIQUE REFERENCES appointment(id),
  staff_id        uuid NOT NULL REFERENCES staff(id),
  customer_id     uuid NOT NULL REFERENCES customer(id),
  rating_cut      int CHECK (rating_cut BETWEEN 1 AND 5),
  rating_beard    int CHECK (rating_beard BETWEEN 1 AND 5),
  rating_service  int NOT NULL CHECK (rating_service BETWEEN 1 AND 5),
  comment         text NOT NULL DEFAULT '',
  status          text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  hidden_reason   text,
  reply_staff     text,
  reply_salon     text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE policy (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  staff_id    uuid REFERENCES staff(id) ON DELETE CASCADE,
  key         text NOT NULL,
  value       jsonb NOT NULL,
  updated_by  uuid REFERENCES app_user(id),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (tenant_id, staff_id, key)
);

CREATE TABLE notification (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES app_user(id),
  channel     text NOT NULL CHECK (channel IN ('push', 'sms', 'email')),
  template    text NOT NULL,
  payload     jsonb NOT NULL DEFAULT '{}',
  send_at     timestamptz NOT NULL DEFAULT now(),
  sent_at     timestamptz,
  status      text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'cancelled'))
);

CREATE TABLE audit_log (
  id         bigserial PRIMARY KEY,
  tenant_id  uuid NOT NULL,
  actor_id   uuid,
  action     text NOT NULL,
  entity     text NOT NULL,
  entity_id  uuid,
  diff       jsonb,
  at         timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- audit trigger

CREATE FUNCTION audit_row() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  old_j jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  new_j jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  changed jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(k, jsonb_build_object('from', old_j -> k, 'to', new_j -> k))
      INTO changed
      FROM jsonb_object_keys(new_j) k
     WHERE old_j -> k IS DISTINCT FROM new_j -> k AND k <> 'updated_at';
    IF changed IS NULL THEN RETURN NEW; END IF;
  ELSE
    changed := coalesce(new_j, old_j);
  END IF;
  INSERT INTO audit_log (tenant_id, actor_id, action, entity, entity_id, diff)
  VALUES ((coalesce(new_j, old_j) ->> 'tenant_id')::uuid,
          app_user_id(),
          lower(TG_OP),
          TG_TABLE_NAME,
          (coalesce(new_j, old_j) ->> 'id')::uuid,
          changed);
  RETURN coalesce(NEW, OLD);
END $$;

CREATE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE TRIGGER appointment_touch BEFORE UPDATE ON appointment FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON appointment FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON payment FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON policy FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON rate FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON service FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON membership FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit AFTER UPDATE ON review FOR EACH ROW EXECUTE FUNCTION audit_row();

-- ---------------------------------------------------------------- row level security

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'membership','branch','opening_hours','closure','staff','shift','shift_override','time_off',
    'service','staff_service','rate','home_profile','customer','customer_address','appointment',
    'appointment_item','payment','ledger_entry','review','policy','notification','audit_log'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
END $$;

-- Busy periods of one person across every account, with no details. Lets availability
-- respect a barber's bookings in other accounts without exposing them.
CREATE FUNCTION person_busy(p_user uuid, p_from timestamptz, p_to timestamptz)
RETURNS TABLE (starts timestamptz, ends timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT lower(period), upper(period) FROM appointment
   WHERE staff_user_id = p_user
     AND status IN ('held', 'requested', 'booked', 'checked_in', 'in_chair')
     AND NOT (status = 'held' AND hold_expires_at < now())
     AND NOT (status = 'requested' AND respond_by < now())
     AND period && tstzrange(p_from, p_to, '[)')
$$;

-- Release stale holds and unanswered home requests for one person, in every account.
CREATE FUNCTION expire_stale(p_user uuid) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  UPDATE appointment SET status = 'expired'
   WHERE (p_user IS NULL OR staff_user_id = p_user)
     AND ((status = 'held' AND hold_expires_at < now())
       OR (status = 'requested' AND respond_by < now()));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

GRANT USAGE ON SCHEMA public TO strop_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO strop_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO strop_app;
GRANT EXECUTE ON FUNCTION person_busy(uuid, timestamptz, timestamptz), expire_stale(uuid) TO strop_app;
-- Public reference tables: no tenant column, readable by the API.
REVOKE UPDATE, DELETE ON plan FROM strop_app;
