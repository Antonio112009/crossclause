-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.company_bank_view_change ADD COLUMN permission text NOT NULL DEFAULT 'view'
  CHECK (permission IN ('view', 'include'));

CREATE INDEX company_bank_permission_latest
  ON crossclause.company_bank_view_change (organisation_id, recipient_id, membership_joined_at, permission, event_id DESC);

ALTER TABLE crossclause.contract_revision
  ADD COLUMN bank_details_version integer,
  ADD COLUMN bank_details_clause text,
  ADD CONSTRAINT bank_details_insertion_complete
    CHECK ((bank_details_version IS NULL) = (bank_details_clause IS NULL)
      AND (bank_details_clause IS NULL OR (draft->'clauses') ? bank_details_clause)),
  ADD FOREIGN KEY (organisation_id, bank_details_version) REFERENCES crossclause.company_bank_details_version;
GRANT INSERT (bank_details_version, bank_details_clause) ON crossclause.contract_revision TO crossclause_app;

CREATE OR REPLACE FUNCTION crossclause.can_read_current_company_bank_details(target_organisation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $access$
  SELECT target_organisation = nullif(current_setting('crossclause.organisation_id', true), '')::uuid AND EXISTS (
    SELECT FROM crossclause.membership AS member
    WHERE member.organisation_id = target_organisation
      AND member.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND member.revoked_at IS NULL
      AND (member.permission_role = 'owner' OR (SELECT grant_change.allowed
        FROM crossclause.company_bank_view_change AS grant_change
        WHERE (grant_change.organisation_id, grant_change.recipient_id, grant_change.membership_joined_at)
          = (member.organisation_id, member.account_id, member.joined_at) AND grant_change.permission = 'view'
        ORDER BY grant_change.event_id DESC LIMIT 1))
  )
$access$;

CREATE FUNCTION crossclause.change_company_bank_access(target_organisation uuid, recipient uuid,
  expected_membership text, expected_event bigint, allow_access boolean, change_request uuid, access_permission text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $change$
DECLARE
  current_actor uuid := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
  recorded crossclause.company_bank_view_change%ROWTYPE;
  latest crossclause.company_bank_view_change%ROWTYPE;
  recipient_joined timestamptz;
  recipient_name text;
BEGIN
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE OR recipient IS NULL
    OR expected_event IS NULL OR expected_event < 0 OR allow_access IS NULL OR change_request IS NULL
    OR access_permission IS NULL OR access_permission NOT IN ('view', 'include') THEN
    RETURN false;
  END IF;

  -- Use the same organisation lock as removal, restoration and role changes.
  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || target_organisation::text, 0));
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE THEN
    RETURN false;
  END IF;

  SELECT * INTO recorded FROM crossclause.company_bank_view_change
    WHERE organisation_id = target_organisation AND request_id = change_request;
  IF FOUND THEN
    RETURN recorded.actor_id = current_actor AND recorded.recipient_id = recipient
      AND extract(epoch FROM recorded.membership_joined_at)::text = expected_membership
      AND recorded.previous_event_id = expected_event AND recorded.allowed = allow_access
      AND recorded.permission = access_permission;
  END IF;

  SELECT member.joined_at, account.display_name INTO recipient_joined, recipient_name
  FROM crossclause.membership AS member JOIN crossclause.account AS account USING (account_id)
  WHERE member.organisation_id = target_organisation AND member.account_id = recipient AND member.revoked_at IS NULL
    AND member.permission_role <> 'owner' AND extract(epoch FROM member.joined_at)::text = expected_membership
    AND (access_permission = 'view' OR NOT allow_access OR member.permission_role = 'editor');
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT * INTO latest FROM crossclause.company_bank_view_change
    WHERE organisation_id = target_organisation AND recipient_id = recipient AND membership_joined_at = recipient_joined
      AND permission = access_permission
    ORDER BY event_id DESC LIMIT 1;
  IF expected_event <> coalesce(latest.event_id, 0) THEN
    RETURN false;
  END IF;
  IF allow_access = coalesce(latest.allowed, false) THEN
    RETURN true;
  END IF;

  INSERT INTO crossclause.company_bank_view_change (organisation_id, request_id, recipient_id, recipient_name,
    membership_joined_at, previous_event_id, allowed, actor_id, actor_name, permission)
  SELECT target_organisation, change_request, recipient, recipient_name, recipient_joined,
    expected_event, allow_access, current_actor, actor.display_name, access_permission
  FROM crossclause.account AS actor WHERE actor.account_id = current_actor;
  RETURN FOUND;
END;
$change$;

CREATE FUNCTION crossclause.can_include_company_bank_details(target_organisation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $access$
  SELECT crossclause.can_read_current_company_bank_details(target_organisation) AND EXISTS (
    SELECT FROM crossclause.membership AS member
    WHERE member.organisation_id = target_organisation
      AND member.account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND member.revoked_at IS NULL
      AND (member.permission_role = 'owner' OR (member.permission_role = 'editor' AND (SELECT grant_change.allowed
        FROM crossclause.company_bank_view_change AS grant_change
        WHERE (grant_change.organisation_id, grant_change.recipient_id, grant_change.membership_joined_at)
          = (member.organisation_id, member.account_id, member.joined_at) AND grant_change.permission = 'include'
        ORDER BY grant_change.event_id DESC LIMIT 1)))
  )
$access$;

CREATE OR REPLACE FUNCTION crossclause.change_company_bank_view(target_organisation uuid, recipient uuid,
  expected_membership text, expected_event bigint, allow_view boolean, change_request uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $view$
  SELECT crossclause.change_company_bank_access(target_organisation, recipient, expected_membership,
    expected_event, allow_view, change_request, 'view')
$view$;

REVOKE ALL ON FUNCTION crossclause.change_company_bank_access(uuid, uuid, text, bigint, boolean, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.can_include_company_bank_details(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.change_company_bank_access(uuid, uuid, text, bigint, boolean, uuid, text) TO crossclause_app;
GRANT EXECUTE ON FUNCTION crossclause.can_include_company_bank_details(uuid) TO crossclause_app;

CREATE POLICY contract_bank_details_insert_current ON crossclause.contract_revision AS RESTRICTIVE
  FOR INSERT TO crossclause_app WITH CHECK (
    bank_details_version IS NULL OR (
      crossclause.can_include_company_bank_details(organisation_id)
      AND EXISTS (
        SELECT FROM crossclause.read_current_company_bank_details(organisation_id) AS details
        WHERE details.version = bank_details_version AND details.instructions <> ''
      )
    )
  );
