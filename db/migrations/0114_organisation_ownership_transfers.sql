-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.organisation_ownership_transfer (
  organisation_id uuid NOT NULL REFERENCES crossclause.organisation,
  offer_id uuid NOT NULL,
  sender_id uuid NOT NULL,
  sender_name text NOT NULL,
  sender_joined_at timestamptz NOT NULL,
  recipient_id uuid NOT NULL,
  recipient_name text NOT NULL,
  recipient_joined_at timestamptz NOT NULL,
  recipient_role text NOT NULL CHECK (recipient_role IN ('editor', 'reviewer', 'reader')),
  recipient_role_event bigint NOT NULL CHECK (recipient_role_event >= 0),
  offered_at timestamptz NOT NULL,
  outcome text CHECK (outcome IN ('accepted', 'declined', 'withdrawn')),
  decided_at timestamptz,
  decision_request_id uuid,
  PRIMARY KEY (organisation_id, offer_id),
  UNIQUE (organisation_id, decision_request_id),
  FOREIGN KEY (organisation_id, sender_id) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, recipient_id) REFERENCES crossclause.membership,
  CHECK (sender_id <> recipient_id),
  CHECK ((outcome IS NULL) = (decided_at IS NULL) AND (outcome IS NULL) = (decision_request_id IS NULL))
);

CREATE INDEX organisation_ownership_transfer_timeline
  ON crossclause.organisation_ownership_transfer (organisation_id, offered_at DESC, offer_id DESC);
ALTER TABLE crossclause.organisation_ownership_transfer ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.organisation_ownership_transfer FORCE ROW LEVEL SECURITY;

CREATE POLICY ownership_transfer_member_read ON crossclause.organisation_ownership_transfer
  FOR SELECT TO crossclause_app USING (EXISTS (
    SELECT FROM crossclause.membership AS viewer
    WHERE viewer.organisation_id = organisation_ownership_transfer.organisation_id
      AND viewer.revoked_at IS NULL
      AND (viewer.permission_role = 'owner' OR (viewer.account_id = organisation_ownership_transfer.recipient_id
        AND viewer.joined_at = organisation_ownership_transfer.recipient_joined_at AND outcome IS NULL
        AND offered_at + interval '24 hours' > now()))
  ));

CREATE POLICY ownership_transfer_definer ON crossclause.organisation_ownership_transfer
  TO crossclause_migrator
  USING (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid)
  WITH CHECK (organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid);
GRANT SELECT ON crossclause.organisation_ownership_transfer TO crossclause_app;

CREATE POLICY ownership_transfer_change_role ON crossclause.membership FOR UPDATE TO crossclause_migrator
  USING (revoked_at IS NULL AND EXISTS (
    SELECT FROM crossclause.organisation_ownership_transfer AS offer
    WHERE offer.organisation_id = membership.organisation_id
      AND offer.offer_id = nullif(current_setting('crossclause.accepting_ownership_transfer', true), '')::uuid
      AND offer.recipient_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND offer.outcome IS NULL
      AND ((offer.sender_id, offer.sender_joined_at, 'owner') = (membership.account_id, membership.joined_at, membership.permission_role)
        OR (offer.recipient_id, offer.recipient_joined_at, offer.recipient_role)
          = (membership.account_id, membership.joined_at, membership.permission_role))
  )) WITH CHECK (revoked_at IS NULL AND EXISTS (
    SELECT FROM crossclause.organisation_ownership_transfer AS offer
    WHERE offer.organisation_id = membership.organisation_id
      AND offer.offer_id = nullif(current_setting('crossclause.accepting_ownership_transfer', true), '')::uuid
      AND offer.recipient_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
      AND offer.outcome IS NULL
      AND ((offer.sender_id, offer.sender_joined_at, 'reader') = (membership.account_id, membership.joined_at, membership.permission_role)
        OR (offer.recipient_id, offer.recipient_joined_at, 'owner')
          = (membership.account_id, membership.joined_at, membership.permission_role))
  ));

CREATE FUNCTION crossclause.offer_organisation_ownership(target_organisation uuid, recipient uuid,
  expected_membership text, expected_role_event bigint, request_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $offer$
DECLARE
  current_actor uuid := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
  recorded crossclause.organisation_ownership_transfer%ROWTYPE;
BEGIN
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE OR recipient IS NULL
    OR recipient = current_actor OR request_id IS NULL THEN
    RETURN false;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || target_organisation::text, 0));
  IF crossclause.manages_project_access(target_organisation) IS NOT TRUE THEN
    RETURN false;
  END IF;

  SELECT * INTO recorded FROM crossclause.organisation_ownership_transfer
    WHERE organisation_id = target_organisation AND offer_id = request_id;
  IF FOUND THEN
    RETURN recorded.sender_id = current_actor AND recorded.recipient_id = recipient
      AND extract(epoch FROM recorded.recipient_joined_at)::text = expected_membership
      AND recorded.recipient_role_event = expected_role_event;
  END IF;

  IF EXISTS (SELECT FROM crossclause.organisation_ownership_transfer
    WHERE organisation_id = target_organisation AND outcome IS NULL AND offered_at + interval '24 hours' > clock_timestamp()) THEN
    RETURN false;
  END IF;

  INSERT INTO crossclause.organisation_ownership_transfer (organisation_id, offer_id, sender_id, sender_name, sender_joined_at,
    recipient_id, recipient_name, recipient_joined_at, recipient_role, recipient_role_event, offered_at)
  SELECT target_organisation, request_id, sender.account_id, sender_account.display_name, sender.joined_at,
    member.account_id, member_account.display_name, member.joined_at, member.permission_role, expected_role_event, clock_timestamp()
  FROM crossclause.membership AS sender
  JOIN crossclause.account AS sender_account ON sender_account.account_id = sender.account_id
  JOIN crossclause.membership AS member ON member.organisation_id = sender.organisation_id AND member.account_id = recipient
  JOIN crossclause.account AS member_account ON member_account.account_id = recipient
  WHERE sender.organisation_id = target_organisation AND sender.account_id = current_actor
    AND sender.revoked_at IS NULL AND sender.permission_role = 'owner'
    AND member.revoked_at IS NULL AND member.permission_role <> 'owner'
    AND extract(epoch FROM member.joined_at)::text = expected_membership
    AND expected_role_event = coalesce((
      SELECT max(history.event_id) FROM crossclause.organisation_member_role_change AS history
      WHERE history.organisation_id = target_organisation AND history.affected_id = recipient
    ), 0);
  RETURN FOUND;
END;
$offer$;

CREATE FUNCTION crossclause.decide_organisation_ownership(target_organisation uuid, target_offer uuid,
  selection text, request_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $decision$
DECLARE
  current_actor uuid := nullif(current_setting('crossclause.actor_id', true), '')::uuid;
  offer crossclause.organisation_ownership_transfer%ROWTYPE;
  invitations uuid[];
  updated_members bigint;
  previous_transfer text := current_setting('crossclause.accepting_ownership_transfer', true);
BEGIN
  IF target_organisation IS DISTINCT FROM nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    OR current_actor IS NULL OR target_offer IS NULL OR request_id IS NULL
    OR selection IS NULL OR selection NOT IN ('accepted', 'declined', 'withdrawn') THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || target_organisation::text, 0));
  IF NOT EXISTS (SELECT FROM crossclause.membership
    WHERE (organisation_id, account_id) = (target_organisation, current_actor) AND revoked_at IS NULL) THEN
    RETURN false;
  END IF;
  SELECT * INTO offer FROM crossclause.organisation_ownership_transfer
    WHERE organisation_id = target_organisation AND offer_id = target_offer;
  IF NOT FOUND OR current_actor <> (CASE WHEN selection = 'withdrawn' THEN offer.sender_id ELSE offer.recipient_id END) THEN
    RETURN false;
  END IF;
  IF offer.outcome IS NOT NULL THEN
    RETURN offer.outcome = selection AND offer.decision_request_id = request_id;
  END IF;
  IF offer.offered_at + interval '24 hours' <= clock_timestamp()
    OR EXISTS (SELECT FROM crossclause.organisation_ownership_transfer
      WHERE organisation_id = target_organisation AND decision_request_id = request_id)
    OR NOT EXISTS (SELECT FROM crossclause.membership
      WHERE (organisation_id, account_id, joined_at) = (target_organisation, offer.sender_id, offer.sender_joined_at)
        AND permission_role = 'owner' AND revoked_at IS NULL) THEN
    RETURN false;
  END IF;
  IF selection <> 'withdrawn' AND (NOT EXISTS (SELECT FROM crossclause.membership
      WHERE (organisation_id, account_id, joined_at, permission_role)
        = (target_organisation, offer.recipient_id, offer.recipient_joined_at, offer.recipient_role) AND revoked_at IS NULL)
    OR offer.recipient_role_event <> coalesce((SELECT max(history.event_id)
      FROM crossclause.organisation_member_role_change AS history
      WHERE history.organisation_id = target_organisation AND history.affected_id = offer.recipient_id), 0)) THEN
    RETURN false;
  END IF;

  IF selection = 'accepted' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('organisation-ownership-invitations:' || target_organisation::text, 0));
    -- Invitation redemption locks the invitation before updating a membership or its grants.
    SELECT ARRAY(
      SELECT pending.invitation_id FROM crossclause.project_invitation AS pending
      WHERE pending.organisation_id = target_organisation AND pending.accepted_at IS NULL AND pending.revoked_at IS NULL
        AND pending.expires_at > clock_timestamp()
        AND (pending.invited_by = offer.sender_id OR pending.recipient_email IN (
          SELECT identity.email FROM crossclause_auth."user" AS identity
          WHERE identity.id IN (offer.sender_id, offer.recipient_id)
        ))
      ORDER BY pending.invitation_id FOR UPDATE OF pending
    ) INTO invitations;
    IF offer.offered_at + interval '24 hours' <= clock_timestamp() THEN
      RETURN false;
    END IF;

    PERFORM set_config('crossclause.accepting_ownership_transfer', target_offer::text, true);
    UPDATE crossclause.membership AS member SET permission_role = CASE WHEN member.account_id = offer.sender_id THEN 'reader' ELSE 'owner' END
      WHERE member.organisation_id = target_organisation AND member.account_id IN (offer.sender_id, offer.recipient_id)
        AND member.revoked_at IS NULL;
    GET DIAGNOSTICS updated_members = ROW_COUNT;
    PERFORM set_config('crossclause.accepting_ownership_transfer', coalesce(previous_transfer, ''), true);
    IF updated_members <> 2 THEN
      RAISE EXCEPTION 'Both memberships are required to transfer ownership';
    END IF;
    UPDATE crossclause.project_invitation SET revoked_at = clock_timestamp() WHERE invitation_id = ANY(invitations);
  END IF;

  UPDATE crossclause.organisation_ownership_transfer
    SET outcome = selection, decided_at = clock_timestamp(), decision_request_id = request_id
    WHERE organisation_id = target_organisation AND offer_id = target_offer;
  RETURN FOUND;
END;
$decision$;

REVOKE ALL ON FUNCTION crossclause.offer_organisation_ownership(uuid, uuid, text, bigint, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.decide_organisation_ownership(uuid, uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.offer_organisation_ownership(uuid, uuid, text, bigint, uuid) TO crossclause_app;
GRANT EXECUTE ON FUNCTION crossclause.decide_organisation_ownership(uuid, uuid, text, uuid) TO crossclause_app;

-- Serialise new invitations with ownership handovers before the invitation row exists.
CREATE FUNCTION crossclause.check_invitation_issuer_after_ownership_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $issuer$
BEGIN
  IF nullif(current_setting('crossclause.actor_id', true), '') IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('organisation-ownership-invitations:' || NEW.organisation_id::text, 0));
    IF crossclause.manages_project_access(NEW.organisation_id) IS NOT TRUE THEN
      RETURN NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$issuer$;
REVOKE ALL ON FUNCTION crossclause.check_invitation_issuer_after_ownership_change() FROM PUBLIC;
CREATE TRIGGER project_invitation_check_current_issuer
  BEFORE INSERT ON crossclause.project_invitation
  FOR EACH ROW EXECUTE FUNCTION crossclause.check_invitation_issuer_after_ownership_change();
