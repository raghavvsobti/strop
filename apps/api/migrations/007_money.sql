-- Money: what a pack visit covered, when a pay deal started, and two backstops in the database.

ALTER TABLE payment
  ADD COLUMN customer_pack_id uuid REFERENCES customer_pack(id),
  -- What the pack took off the bill (the list price of the covered service).
  ADD COLUMN pack_minor bigint NOT NULL DEFAULT 0 CHECK (pack_minor >= 0),
  -- What the customer paid the salon for that one visit when he bought the pack. The barber's share is worked out on this.
  ADD COLUMN pack_value_minor bigint NOT NULL DEFAULT 0 CHECK (pack_value_minor >= 0);

-- A deal counts for visits paid from this moment on. Rent starts on the first Monday after it.
ALTER TABLE staff ADD COLUMN deal_since timestamptz NOT NULL DEFAULT now();

-- One day wage per barber and day, one rent per barber and week (dated on its Monday).
CREATE UNIQUE INDEX one_wage_or_rent ON ledger_entry (tenant_id, staff_id, reason, business_date) WHERE reason IN ('wage', 'rent');

CREATE INDEX ON payment (tenant_id, business_date);
CREATE INDEX ON refund (tenant_id, business_date);
CREATE INDEX ON refund (appointment_id);
CREATE INDEX ON tender (appointment_id);
CREATE INDEX ON sale (appointment_id);
CREATE INDEX ON ledger_entry (tenant_id, business_date);

-- The API checks this first and answers in words. This is the last line: no money row lands on a closed day.
CREATE FUNCTION refuse_closed_day() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM day_close d WHERE d.tenant_id = NEW.tenant_id AND d.date = NEW.business_date AND d.reopened_at IS NULL) THEN
    RAISE EXCEPTION 'day % is closed', NEW.business_date USING ERRCODE = 'check_violation', CONSTRAINT = 'day_closed';
  END IF;
  RETURN NEW;
END $$;
-- Named to run after payment_business_date, which fills the date.
CREATE TRIGGER refuse_closed_day BEFORE INSERT ON payment FOR EACH ROW EXECUTE FUNCTION refuse_closed_day();
CREATE TRIGGER refuse_closed_day BEFORE INSERT ON tender FOR EACH ROW EXECUTE FUNCTION refuse_closed_day();
CREATE TRIGGER refuse_closed_day BEFORE INSERT ON refund FOR EACH ROW EXECUTE FUNCTION refuse_closed_day();
CREATE TRIGGER refuse_closed_day BEFORE INSERT ON sale FOR EACH ROW EXECUTE FUNCTION refuse_closed_day();
