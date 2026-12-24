-- Account area: account menu with grants, account deletion after 30 days, texts sent once.

ALTER TABLE app_user ADD COLUMN erased_at timestamptz;      -- personal details removed, 30 days after deleted_at
ALTER TABLE time_off ADD COLUMN reason text NOT NULL DEFAULT '';

-- A text with payload.once goes out one time per salon and template, however many API servers run.
CREATE UNIQUE INDEX one_text_per_reason ON notification (tenant_id, template, (payload ->> 'once'))
  WHERE channel = 'sms' AND payload ->> 'once' IS NOT NULL;

-- Three lookups across salons. They return ids, roles and grants, never names or phone numbers.
-- strop_definer may read only the columns they need.
GRANT CREATE ON SCHEMA public TO strop_definer;
GRANT SELECT (tenant_id, user_id) ON customer TO strop_definer;
GRANT SELECT (tenant_id, channel, status, send_at) ON notification TO strop_definer;
CREATE POLICY definer_customer_links ON customer FOR SELECT TO strop_definer USING (true);
CREATE POLICY definer_text_queue ON notification FOR SELECT TO strop_definer USING (true);

CREATE FUNCTION membership_grants(p_user uuid)
RETURNS TABLE (tenant_id uuid, role text, grants jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT tenant_id, role, grants FROM membership WHERE user_id = p_user AND status = 'active'
$$;

-- Salons where this person is a customer: to cancel visits and remove details when he deletes his account.
CREATE FUNCTION customer_salons(p_user uuid) RETURNS TABLE (tenant_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT tenant_id FROM customer WHERE user_id = p_user
$$;

-- Salons that may have a text to send around this time, so the dispatcher skips the quiet ones.
CREATE FUNCTION salons_with_texts(p_now timestamptz) RETURNS TABLE (tenant_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT tenant_id FROM notification WHERE channel = 'sms' AND status = 'queued' AND send_at <= p_now
  UNION
  SELECT tenant_id FROM appointment WHERE status = 'booked' AND service_start BETWEEN p_now AND p_now + interval '40 hours'
  UNION
  SELECT tenant_id FROM appointment WHERE status = 'completed' AND service_end BETWEEN p_now - interval '24 hours' AND p_now
$$;

ALTER FUNCTION membership_grants(uuid) OWNER TO strop_definer;
ALTER FUNCTION customer_salons(uuid) OWNER TO strop_definer;
ALTER FUNCTION salons_with_texts(timestamptz) OWNER TO strop_definer;
REVOKE CREATE ON SCHEMA public FROM strop_definer;
REVOKE EXECUTE ON FUNCTION membership_grants(uuid), customer_salons(uuid), salons_with_texts(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION membership_grants(uuid), customer_salons(uuid), salons_with_texts(timestamptz) TO strop_app;
