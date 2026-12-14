-- The accounts a user belongs to, across tenants, for the account switcher.
-- Returns ids and roles only.
CREATE FUNCTION membership_lookup(p_user uuid)
RETURNS TABLE (tenant_id uuid, role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT tenant_id, role FROM membership WHERE user_id = p_user AND status = 'active'
$$;
GRANT EXECUTE ON FUNCTION membership_lookup(uuid) TO strop_app;
