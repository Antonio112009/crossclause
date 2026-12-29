-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.company_bank_details_version (
  organisation_id uuid NOT NULL REFERENCES crossclause.organisation,
  version integer NOT NULL CHECK (version > 0),
  request_id uuid NOT NULL,
  recorded_by uuid NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  instructions text NOT NULL CHECK (char_length(instructions) <= 800 AND translate(instructions, E'\n', '') !~ '[[:cntrl:]]'),
  PRIMARY KEY (organisation_id, version),
  UNIQUE (organisation_id, request_id),
  FOREIGN KEY (organisation_id, recorded_by) REFERENCES crossclause.membership
);

CREATE TABLE crossclause.company_bank_view_change (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organisation_id uuid NOT NULL REFERENCES crossclause.organisation,
  request_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  recipient_name text NOT NULL,
  membership_joined_at timestamptz NOT NULL,
  previous_event_id bigint NOT NULL CHECK (previous_event_id >= 0),
  allowed boolean NOT NULL,
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (organisation_id, request_id),
  FOREIGN KEY (organisation_id, recipient_id) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership
);

CREATE INDEX company_bank_view_change_member
  ON crossclause.company_bank_view_change (organisation_id, recipient_id, membership_joined_at, event_id DESC);
CREATE INDEX company_bank_view_change_timeline
  ON crossclause.company_bank_view_change (organisation_id, event_id DESC);

ALTER TABLE crossclause.company_bank_details_version ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.company_bank_details_version FORCE ROW LEVEL SECURITY;
ALTER TABLE crossclause.company_bank_view_change ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.company_bank_view_change FORCE ROW LEVEL SECURITY;

CREATE POLICY company_bank_details_owner_read ON crossclause.company_bank_details_version
  FOR SELECT TO crossclause_app USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = company_bank_details_version.organisation_id
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));
CREATE POLICY company_bank_details_owner_append ON crossclause.company_bank_details_version
  FOR INSERT TO crossclause_app WITH CHECK (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = company_bank_details_version.organisation_id AND owner.account_id = recorded_by
      AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
  ));
CREATE POLICY company_bank_details_scoped_definer_read ON crossclause.company_bank_details_version
  FOR SELECT TO crossclause_migrator USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  );

CREATE POLICY company_bank_view_owner_read ON crossclause.company_bank_view_change
  FOR SELECT TO crossclause_app USING (EXISTS (
    SELECT FROM crossclause.membership AS member
    WHERE member.organisation_id = company_bank_view_change.organisation_id AND member.revoked_at IS NULL
      AND member.permission_role = 'owner'
  ));
CREATE POLICY company_bank_view_scoped_definer_read ON crossclause.company_bank_view_change
  FOR SELECT TO crossclause_migrator USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
  );
CREATE POLICY company_bank_view_owner_append ON crossclause.company_bank_view_change
  FOR INSERT TO crossclause_migrator WITH CHECK (
    crossclause.manages_project_access(organisation_id)
    AND actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  );

GRANT SELECT ON crossclause.company_bank_details_version, crossclause.company_bank_view_change TO crossclause_app;
GRANT INSERT (organisation_id, version, request_id, recorded_by, instructions)
  ON crossclause.company_bank_details_version TO crossclause_app;

CREATE FUNCTION crossclause.can_read_current_company_bank_details(target_organisation uuid)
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
          = (member.organisation_id, member.account_id, member.joined_at)
        ORDER BY grant_change.event_id DESC LIMIT 1))
  )
$access$;

CREATE FUNCTION crossclause.read_current_company_bank_details(target_organisation uuid)
RETURNS TABLE (version integer, instructions text, recorded_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $details$
  SELECT saved.version, saved.instructions, saved.recorded_at
  FROM crossclause.company_bank_details_version AS saved
  WHERE saved.organisation_id = target_organisation AND crossclause.can_read_current_company_bank_details(target_organisation)
  ORDER BY saved.version DESC LIMIT 1
$details$;

CREATE FUNCTION crossclause.change_company_bank_view(target_organisation uuid, recipient uuid,
  expected_membership text, expected_event bigint, allow_view boolean, change_request uuid)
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
    OR expected_event IS NULL OR expected_event < 0 OR allow_view IS NULL OR change_request IS NULL THEN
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
      AND recorded.previous_event_id = expected_event AND recorded.allowed = allow_view;
  END IF;

  SELECT member.joined_at, account.display_name INTO recipient_joined, recipient_name
  FROM crossclause.membership AS member JOIN crossclause.account AS account USING (account_id)
  WHERE member.organisation_id = target_organisation AND member.account_id = recipient AND member.revoked_at IS NULL
    AND member.permission_role <> 'owner' AND extract(epoch FROM member.joined_at)::text = expected_membership;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT * INTO latest FROM crossclause.company_bank_view_change
    WHERE organisation_id = target_organisation AND recipient_id = recipient AND membership_joined_at = recipient_joined
    ORDER BY event_id DESC LIMIT 1;
  IF expected_event <> coalesce(latest.event_id, 0) THEN
    RETURN false;
  END IF;
  IF allow_view = coalesce(latest.allowed, false) THEN
    RETURN true;
  END IF;

  INSERT INTO crossclause.company_bank_view_change (organisation_id, request_id, recipient_id, recipient_name,
    membership_joined_at, previous_event_id, allowed, actor_id, actor_name)
  SELECT target_organisation, change_request, recipient, recipient_name, recipient_joined,
    expected_event, allow_view, current_actor, actor.display_name
  FROM crossclause.account AS actor WHERE actor.account_id = current_actor;
  RETURN FOUND;
END;
$change$;

REVOKE ALL ON FUNCTION crossclause.can_read_current_company_bank_details(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.read_current_company_bank_details(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.change_company_bank_view(uuid, uuid, text, bigint, boolean, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.can_read_current_company_bank_details(uuid) TO crossclause_app;
GRANT EXECUTE ON FUNCTION crossclause.read_current_company_bank_details(uuid) TO crossclause_app;
GRANT EXECUTE ON FUNCTION crossclause.change_company_bank_view(uuid, uuid, text, bigint, boolean, uuid) TO crossclause_app;
