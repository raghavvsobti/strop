-- When a visit really started, whether a cancellation came late, and which booking an offer holds.

ALTER TABLE appointment
  ADD COLUMN started_at timestamptz,
  ADD COLUMN late_cancel boolean NOT NULL DEFAULT false;   -- the customer cancelled inside the cut-off

CREATE FUNCTION appointment_started() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'in_chair' AND NEW.started_at IS NULL THEN NEW.started_at := now(); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER appointment_started BEFORE INSERT OR UPDATE OF status ON appointment
  FOR EACH ROW EXECUTE FUNCTION appointment_started();

-- Past visits: the audit log knows when each one moved to the chair.
-- Row level security is forced for the owner as well: switch it off for the backfill only.
ALTER TABLE appointment NO FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_log NO FORCE ROW LEVEL SECURITY;
ALTER TABLE appointment DISABLE TRIGGER audit;
ALTER TABLE appointment DISABLE TRIGGER appointment_touch;
UPDATE appointment a SET started_at = l.at
  FROM (SELECT entity_id, min(at) AS at FROM audit_log
         WHERE entity = 'appointment' AND action = 'update' AND diff -> 'status' ->> 'to' = 'in_chair' GROUP BY entity_id) l
 WHERE l.entity_id = a.id;
ALTER TABLE appointment ENABLE TRIGGER audit;
ALTER TABLE appointment ENABLE TRIGGER appointment_touch;
ALTER TABLE audit_log FORCE ROW LEVEL SECURITY;
ALTER TABLE appointment FORCE ROW LEVEL SECURITY;

-- An open offer keeps the time with a held booking, so the database itself refuses anyone else.
ALTER TABLE waitlist_offer ADD COLUMN appointment_id uuid REFERENCES appointment(id);
CREATE UNIQUE INDEX one_open_offer ON waitlist_offer (waitlist_id) WHERE status = 'open';
CREATE UNIQUE INDEX ON waitlist_offer (appointment_id);

-- Which salons have an offer to pass on, or a line or offer text to send at once. Ids only, so one small query covers all salons.
GRANT CREATE ON SCHEMA public TO strop_definer;
GRANT SELECT ON waitlist_offer, notification TO strop_definer;
CREATE POLICY definer_offers ON waitlist_offer FOR SELECT TO strop_definer USING (true);
CREATE POLICY definer_notifications ON notification FOR SELECT TO strop_definer USING (true);
CREATE FUNCTION tenants_with_people_work() RETURNS TABLE (tenant_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.tenant_id FROM waitlist_offer o WHERE o.status = 'open' AND o.expires_at <= now()
  UNION
  SELECT n.tenant_id FROM notification n
   WHERE n.status = 'queued' AND n.channel = 'sms' AND n.template IN ('text_line', 'text_offer') AND n.send_at <= now()
$$;
ALTER FUNCTION tenants_with_people_work() OWNER TO strop_definer;
REVOKE CREATE ON SCHEMA public FROM strop_definer;
REVOKE EXECUTE ON FUNCTION tenants_with_people_work() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tenants_with_people_work() TO strop_app;
CREATE INDEX queued_texts ON notification (send_at) WHERE status = 'queued' AND channel = 'sms';
