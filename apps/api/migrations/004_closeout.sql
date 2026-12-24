-- Closeout: walk-in line, waitlist, cut cards, day close, checkout, packs, gift cards,
-- products, refunds, pay deals, access roles, account settings.
-- Every table with a tenant_id gets the same forced row level security as the core schema.

-- ---------------------------------------------------------------- account

ALTER TABLE app_user
  ADD COLUMN notify_prefs jsonb NOT NULL DEFAULT '{"dayBefore":true,"twoHours":true,"late":true,"rate":true,"news":false}',
  ADD COLUMN language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'ar')),
  ADD COLUMN deleted_at timestamptz;

ALTER TABLE refresh_token
  ADD COLUMN session_id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN device text NOT NULL DEFAULT '',
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX ON refresh_token (user_id, session_id);

-- ---------------------------------------------------------------- roles and pay deals

ALTER TABLE membership DROP CONSTRAINT membership_role_check;
ALTER TABLE membership ADD CONSTRAINT membership_role_check CHECK (role IN ('owner', 'admin', 'desk', 'barber'));

-- share: the barber gets commission_bps of services. rent: keeps every sale, owes rent weekly.
-- wage: a day rate, plus a share of services above a daily target.
ALTER TABLE staff
  ADD COLUMN deal text NOT NULL DEFAULT 'share' CHECK (deal IN ('share', 'rent', 'wage')),
  ADD COLUMN rent_week_minor bigint NOT NULL DEFAULT 0 CHECK (rent_week_minor >= 0),
  ADD COLUMN wage_day_minor bigint NOT NULL DEFAULT 0 CHECK (wage_day_minor >= 0),
  ADD COLUMN wage_target_minor bigint NOT NULL DEFAULT 0 CHECK (wage_target_minor >= 0),
  ADD COLUMN wage_above_bps int NOT NULL DEFAULT 0 CHECK (wage_above_bps BETWEEN 0 AND 10000),
  ADD COLUMN product_bps int NOT NULL DEFAULT 0 CHECK (product_bps BETWEEN 0 AND 10000);

ALTER TABLE tenant
  ADD COLUMN tax jsonb NOT NULL DEFAULT '{"label":"","bps":0,"number":""}',
  ADD COLUMN cash_float_minor bigint NOT NULL DEFAULT 0 CHECK (cash_float_minor >= 0),
  ADD COLUMN queue_open boolean NOT NULL DEFAULT true;

-- ---------------------------------------------------------------- customers

ALTER TABLE customer
  ADD COLUMN skin_note text NOT NULL DEFAULT '',
  ADD COLUMN preferences text NOT NULL DEFAULT '';
CREATE INDEX ON customer (tenant_id, phone);

ALTER TABLE appointment
  ADD COLUMN guest_name text,                       -- who sits down, when it is not the account holder
  ADD COLUMN group_id uuid,
  ADD COLUMN customer_note text NOT NULL DEFAULT '',
  ADD COLUMN confirmed_at timestamptz,              -- customer answered "I'm coming"
  ADD COLUMN arrived_at timestamptz,                -- barber went inside on a home visit
  ADD COLUMN left_at timestamptz;                   -- barber is safely outside again
CREATE INDEX ON appointment (tenant_id, group_id) WHERE group_id IS NOT NULL;

-- One saved cut. Lengths in tenths of a millimetre, from the neckline up.
CREATE TABLE cut_record (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  customer_id     uuid NOT NULL REFERENCES customer(id) ON DELETE CASCADE,
  appointment_id  uuid UNIQUE REFERENCES appointment(id) ON DELETE SET NULL,
  staff_id        uuid NOT NULL REFERENCES staff(id),
  title           text NOT NULL DEFAULT '',
  neck_tmm        int NOT NULL CHECK (neck_tmm BETWEEN 0 AND 3000),
  sides_from_tmm  int NOT NULL CHECK (sides_from_tmm BETWEEN 0 AND 3000),
  sides_to_tmm    int NOT NULL CHECK (sides_to_tmm BETWEEN 0 AND 3000),
  top_tmm         int NOT NULL CHECK (top_tmm BETWEEN 0 AND 3000),
  beard_tmm       int CHECK (beard_tmm BETWEEN 0 AND 3000),
  note            text NOT NULL DEFAULT '',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON cut_record (tenant_id, customer_id, created_at DESC);

-- ---------------------------------------------------------------- walk-in line and waitlist

CREATE TABLE queue_entry (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  customer_id     uuid NOT NULL REFERENCES customer(id) ON DELETE CASCADE,
  user_id         uuid REFERENCES app_user(id),
  name            text NOT NULL,
  service_ids     uuid[] NOT NULL,
  staff_id        uuid REFERENCES staff(id),          -- null: first free chair
  position        double precision NOT NULL,          -- order in line; lower goes first
  status          text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'arrived', 'seated', 'left', 'skipped')),
  joined_at       timestamptz NOT NULL DEFAULT now(),
  arrived_at      timestamptz,
  told_next_at    timestamptz,
  appointment_id  uuid REFERENCES appointment(id)
);
CREATE INDEX ON queue_entry (tenant_id, status, position);
CREATE UNIQUE INDEX one_place_in_line ON queue_entry (tenant_id, user_id)
  WHERE user_id IS NOT NULL AND status IN ('waiting', 'arrived');

CREATE TABLE waitlist_entry (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  customer_id  uuid NOT NULL REFERENCES customer(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES app_user(id),
  date         date NOT NULL,
  service_ids  uuid[] NOT NULL,
  staff_id     uuid REFERENCES staff(id),
  any_staff    boolean NOT NULL DEFAULT true,
  windows      text[] NOT NULL,                       -- morning, midday, afternoon, evening
  status       text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'offered', 'booked', 'left', 'expired')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON waitlist_entry (tenant_id, date, status, created_at);

CREATE TABLE waitlist_offer (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  waitlist_id  uuid NOT NULL REFERENCES waitlist_entry(id) ON DELETE CASCADE,
  staff_id     uuid NOT NULL REFERENCES staff(id),
  start_at     timestamptz NOT NULL,
  expires_at   timestamptz NOT NULL,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'taken', 'passed', 'expired')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON waitlist_offer (tenant_id, status, expires_at);

-- Texts an owner or barber sent to fill empty chairs. Used for the twice a month cap.
CREATE TABLE outreach (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  customer_id  uuid NOT NULL REFERENCES customer(id) ON DELETE CASCADE,
  audience     text NOT NULL CHECK (audience IN ('due', 'waitlist', 'lapsed')),
  body         text NOT NULL,
  sent_by      uuid REFERENCES app_user(id),
  sent_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON outreach (tenant_id, customer_id, sent_at DESC);

-- What the owner and a barber agreed in a review talk. Both see it.
CREATE TABLE agreement (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  staff_id    uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  text        text NOT NULL,
  due         date,
  done        boolean NOT NULL DEFAULT false,
  created_by  uuid REFERENCES app_user(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- products, packs, gift cards

CREATE TABLE product (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name           text NOT NULL,
  barcode        text,
  price_minor    bigint CHECK (price_minor >= 0),      -- null: used in the shop, not sold
  stock          int NOT NULL DEFAULT 0 CHECK (stock >= 0),
  reorder_at     int NOT NULL DEFAULT 0 CHECK (reorder_at >= 0),
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX ON product (tenant_id, barcode) WHERE barcode IS NOT NULL;

CREATE TABLE stock_move (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  product_id  uuid NOT NULL REFERENCES product(id) ON DELETE CASCADE,
  delta       int NOT NULL,
  reason      text NOT NULL CHECK (reason IN ('delivery', 'sale', 'shop_use', 'count', 'refund')),
  sale_id     uuid,
  by_user     uuid REFERENCES app_user(id),
  at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pack (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  name         text NOT NULL,
  service_id   uuid NOT NULL REFERENCES service(id),   -- what one visit in the pack covers
  visits       int NOT NULL CHECK (visits BETWEEN 1 AND 100),
  price_minor  bigint NOT NULL CHECK (price_minor >= 0),
  valid_days   int NOT NULL DEFAULT 365 CHECK (valid_days > 0),
  active       boolean NOT NULL DEFAULT true,
  sort         int NOT NULL DEFAULT 0
);

CREATE TABLE customer_pack (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  customer_id  uuid NOT NULL REFERENCES customer(id) ON DELETE CASCADE,
  pack_id      uuid NOT NULL REFERENCES pack(id),
  service_id   uuid NOT NULL REFERENCES service(id),
  visits       int NOT NULL,
  used         int NOT NULL DEFAULT 0,
  expires_at   timestamptz NOT NULL,
  sale_id      uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (used BETWEEN 0 AND visits)
);
CREATE INDEX ON customer_pack (tenant_id, customer_id);

CREATE TABLE gift_card (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  code           text NOT NULL,
  amount_minor   bigint NOT NULL CHECK (amount_minor > 0),
  balance_minor  bigint NOT NULL CHECK (balance_minor >= 0),
  to_name        text NOT NULL DEFAULT '',
  to_phone       text,
  message        text NOT NULL DEFAULT '',
  sale_id        uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code)
);

-- Anything paid for that is not a visit: products over the counter, packs, gift cards.
-- Product lines added to a visit at checkout also land here, linked to the visit.
CREATE TABLE sale (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  appointment_id  uuid REFERENCES appointment(id),
  staff_id        uuid REFERENCES staff(id),           -- who sold it, for the product share
  customer_id     uuid REFERENCES customer(id),
  kind            text NOT NULL CHECK (kind IN ('product', 'pack', 'gift_card')),
  total_minor     bigint NOT NULL CHECK (total_minor >= 0),
  barber_minor    bigint NOT NULL DEFAULT 0,
  business_date   date NOT NULL,
  by_user         uuid REFERENCES app_user(id),
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON sale (tenant_id, business_date);

CREATE TABLE sale_line (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  sale_id      uuid NOT NULL REFERENCES sale(id) ON DELETE CASCADE,
  product_id   uuid REFERENCES product(id),
  name         text NOT NULL,
  qty          int NOT NULL CHECK (qty > 0),
  price_minor  bigint NOT NULL
);

-- ---------------------------------------------------------------- payments

ALTER TABLE payment DROP CONSTRAINT payment_method_check;
ALTER TABLE payment ADD CONSTRAINT payment_method_check
  CHECK (method IN ('cash', 'card', 'transfer', 'other', 'gift_card', 'pack', 'split'));
ALTER TABLE payment
  ADD COLUMN discount_minor bigint NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  ADD COLUMN business_date date,
  ADD COLUMN receipt_no text;

-- How the money came in, one row per method. Sum per visit = services + call-out - discount
-- - pack cover + tip + products. This is what the cash count is checked against.
CREATE TABLE tender (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  appointment_id  uuid REFERENCES appointment(id),
  sale_id         uuid REFERENCES sale(id),
  method          text NOT NULL CHECK (method IN ('cash', 'card', 'transfer', 'other', 'gift_card')),
  amount_minor    bigint NOT NULL,                     -- negative for money given back
  collected_by    text NOT NULL DEFAULT 'salon' CHECK (collected_by IN ('salon', 'barber')),
  gift_card_id    uuid REFERENCES gift_card(id),
  business_date   date NOT NULL,
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON tender (tenant_id, business_date);

CREATE TABLE refund (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  appointment_id  uuid NOT NULL REFERENCES appointment(id),
  amount_minor    bigint NOT NULL CHECK (amount_minor > 0),
  barber_minor    bigint NOT NULL DEFAULT 0 CHECK (barber_minor >= 0),  -- part taken from the barber
  method          text NOT NULL,
  reason          text NOT NULL,
  business_date   date NOT NULL,
  by_user         uuid REFERENCES app_user(id),
  at              timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE ledger_entry
  ADD COLUMN reason text NOT NULL DEFAULT 'visit'
    CHECK (reason IN ('visit', 'product', 'refund', 'rent', 'wage', 'adjustment')),
  ADD COLUMN business_date date;

-- ---------------------------------------------------------------- closing the day

CREATE TABLE day_close (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES tenant(id) ON DELETE CASCADE,
  date            date NOT NULL,
  float_minor     bigint NOT NULL,
  expected_minor  bigint NOT NULL,
  counted_minor   bigint NOT NULL,
  note            text NOT NULL DEFAULT '',
  totals          jsonb NOT NULL,                      -- the day sheet as it was signed
  closed_by       uuid REFERENCES app_user(id),
  closed_at       timestamptz NOT NULL DEFAULT now(),
  reopened_by     uuid REFERENCES app_user(id),
  reopened_at     timestamptz,
  reopen_reason   text
);
-- One live close per day; reopened ones stay as history.
CREATE UNIQUE INDEX one_close_per_day ON day_close (tenant_id, date) WHERE reopened_at IS NULL;

-- Old payments get a tender row and a business date, so past days add up too.
-- Row level security is forced for the owner as well: switch it off for the backfill only.
ALTER TABLE payment NO FORCE ROW LEVEL SECURITY;
ALTER TABLE appointment NO FORCE ROW LEVEL SECURITY;
ALTER TABLE branch NO FORCE ROW LEVEL SECURITY;
ALTER TABLE payment DISABLE TRIGGER audit;
UPDATE payment p SET business_date = (p.received_at AT TIME ZONE b.timezone)::date
  FROM appointment a JOIN branch b ON b.id = a.branch_id WHERE a.id = p.appointment_id;
INSERT INTO tender (tenant_id, appointment_id, method, amount_minor, collected_by, business_date, at)
  SELECT tenant_id, appointment_id, method, amount_minor + tip_minor, collected_by, business_date, received_at FROM payment;
ALTER TABLE payment ENABLE TRIGGER audit;
ALTER TABLE payment FORCE ROW LEVEL SECURITY;
ALTER TABLE appointment FORCE ROW LEVEL SECURITY;
ALTER TABLE branch FORCE ROW LEVEL SECURITY;
-- The business date is the local day the money came in. Filled here when the caller leaves it out.
CREATE FUNCTION payment_business_date() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.business_date IS NULL THEN
    SELECT (NEW.received_at AT TIME ZONE b.timezone)::date INTO NEW.business_date
      FROM appointment a JOIN branch b ON b.id = a.branch_id WHERE a.id = NEW.appointment_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_business_date BEFORE INSERT ON payment FOR EACH ROW EXECUTE FUNCTION payment_business_date();
ALTER TABLE payment ALTER COLUMN business_date SET NOT NULL;

-- ---------------------------------------------------------------- security and audit

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'cut_record','queue_entry','waitlist_entry','waitlist_offer','outreach','agreement','product','stock_move',
    'pack','customer_pack','gift_card','sale','sale_line','tender','refund','day_close'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = app_tenant()) WITH CHECK (tenant_id = app_tenant())', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['staff','product','pack','gift_card','refund','day_close','customer_pack'] LOOP
    EXECUTE format('CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION audit_row()', t);
  END LOOP;
END $$;

-- The API records what happened; it does not rewrite it.
REVOKE UPDATE, DELETE ON audit_log, tender, refund, stock_move FROM strop_app;

-- For the platform owner: which salons there are and when each last closed a day. No money, no names of customers.
GRANT CREATE ON SCHEMA public TO strop_definer;
GRANT SELECT ON staff, day_close TO strop_definer;
CREATE POLICY definer_staff ON staff FOR SELECT TO strop_definer USING (true);
CREATE POLICY definer_day_close ON day_close FOR SELECT TO strop_definer USING (true);
CREATE FUNCTION platform_salons()
RETURNS TABLE (tenant_id uuid, chairs int, last_closed date, last_closed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.tenant_id, count(*) FILTER (WHERE s.active)::int,
         (SELECT max(d.date) FROM day_close d WHERE d.tenant_id = s.tenant_id AND d.reopened_at IS NULL),
         (SELECT max(d.closed_at) FROM day_close d WHERE d.tenant_id = s.tenant_id AND d.reopened_at IS NULL)
    FROM staff s GROUP BY s.tenant_id
$$;
ALTER FUNCTION platform_salons() OWNER TO strop_definer;
REVOKE CREATE ON SCHEMA public FROM strop_definer;
REVOKE EXECUTE ON FUNCTION platform_salons() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform_salons() TO strop_app;
