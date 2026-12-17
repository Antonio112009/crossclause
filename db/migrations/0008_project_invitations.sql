-- SPDX-License-Identifier: AGPL-3.0-only
CREATE TABLE crossclause.project_invitation (
  invitation_id uuid PRIMARY KEY,
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  invited_by uuid NOT NULL,
  recipient_email text NOT NULL CHECK (recipient_email = lower(recipient_email)
    AND char_length(recipient_email) BETWEEN 3 AND 254),
  permission_role text NOT NULL CHECK (permission_role IN ('editor', 'reviewer', 'reader')),
  token_digest bytea NOT NULL UNIQUE CHECK (octet_length(token_digest) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  accepted_at timestamptz,
  accepted_by uuid,
  revoked_at timestamptz,
  CHECK ((accepted_at IS NULL) = (accepted_by IS NULL)),
  CHECK (accepted_at IS NULL OR revoked_at IS NULL),
  FOREIGN KEY (organisation_id, project_id) REFERENCES crossclause.project,
  FOREIGN KEY (organisation_id, invited_by) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, accepted_by) REFERENCES crossclause.membership
);

CREATE INDEX project_invitation_pending ON crossclause.project_invitation (organisation_id, project_id, expires_at)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;

ALTER TABLE crossclause.project_invitation ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.project_invitation FORCE ROW LEVEL SECURITY;

CREATE POLICY invitation_owner_read ON crossclause.project_invitation FOR SELECT TO crossclause_app
  USING (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = project_invitation.organisation_id AND owner.permission_role = 'owner'
  ));

CREATE POLICY invitation_owner_create ON crossclause.project_invitation FOR INSERT TO crossclause_app
  WITH CHECK (EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = project_invitation.organisation_id
      AND owner.account_id = project_invitation.invited_by AND owner.permission_role = 'owner'
  ));

CREATE POLICY invitation_owner_revoke ON crossclause.project_invitation FOR UPDATE TO crossclause_app
  USING (revoked_at IS NULL AND accepted_at IS NULL AND EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = project_invitation.organisation_id AND owner.permission_role = 'owner'
  ))
  WITH CHECK (revoked_at IS NOT NULL AND accepted_at IS NULL AND EXISTS (
    SELECT FROM crossclause.membership AS owner
    WHERE owner.organisation_id = project_invitation.organisation_id AND owner.permission_role = 'owner'
  ));

CREATE POLICY invitation_redeem ON crossclause.project_invitation FOR ALL TO crossclause_migrator
  USING (true) WITH CHECK (true);

CREATE POLICY invitation_active_issuer ON crossclause.membership FOR SELECT TO crossclause_migrator
  USING (permission_role = 'owner' AND revoked_at IS NULL);

CREATE POLICY invitation_grant_recipient ON crossclause.project_grant FOR ALL TO crossclause_migrator
  USING (account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid)
  WITH CHECK (account_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid);

GRANT SELECT (invitation_id, organisation_id, project_id, invited_by, recipient_email, permission_role, token_digest,
  created_at, expires_at, accepted_at, revoked_at) ON crossclause.project_invitation TO crossclause_app;
GRANT INSERT (invitation_id, organisation_id, project_id, invited_by, recipient_email, permission_role, token_digest)
  ON crossclause.project_invitation TO crossclause_app;
GRANT UPDATE (revoked_at) ON crossclause.project_invitation TO crossclause_app;

CREATE FUNCTION crossclause.invitation_allows_signup(digest bytea, nominated_email text)
  RETURNS boolean
  LANGUAGE sql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $signup$
  SELECT EXISTS (
    SELECT FROM crossclause.project_invitation AS invitation
    JOIN crossclause.membership AS issuer ON issuer.organisation_id = invitation.organisation_id
      AND issuer.account_id = invitation.invited_by AND issuer.permission_role = 'owner' AND issuer.revoked_at IS NULL
    WHERE invitation.token_digest = digest AND invitation.recipient_email = nominated_email
      AND invitation.accepted_at IS NULL AND invitation.revoked_at IS NULL AND invitation.expires_at > now()
  ) AND NOT EXISTS (
    SELECT FROM crossclause_auth."user" AS identity WHERE identity.email = nominated_email
  )
$signup$;

CREATE FUNCTION crossclause.redeem_project_invitation(digest bytea, recipient uuid,
  signup_email text DEFAULT NULL, signup_name text DEFAULT NULL, credential_hash text DEFAULT NULL)
  RETURNS TABLE (organisation_id uuid, project_id uuid)
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
AS $redeem$
DECLARE
  invitation crossclause.project_invitation%ROWTYPE;
  email_address text;
  existing_permission text;
BEGIN
  IF signup_email IS NULL THEN
    PERFORM set_config('crossclause.actor_id', recipient::text, true);
    SELECT identity.email INTO email_address
    FROM crossclause_auth."user" AS identity
    JOIN crossclause.account AS actor ON actor.auth_user_id = identity.id
    WHERE identity.id = recipient AND actor.account_id = recipient;
  ELSE
    IF signup_name IS NULL OR credential_hash IS NULL OR recipient IS NULL THEN
      RETURN;
    END IF;
    email_address := signup_email;
  END IF;

  SELECT pending.* INTO invitation
  FROM crossclause.project_invitation AS pending
  JOIN crossclause.membership AS issuer ON issuer.organisation_id = pending.organisation_id
    AND issuer.account_id = pending.invited_by AND issuer.permission_role = 'owner' AND issuer.revoked_at IS NULL
  WHERE pending.token_digest = digest AND pending.recipient_email = email_address
    AND pending.revoked_at IS NULL AND pending.accepted_at IS NULL
  FOR UPDATE OF pending;
  IF NOT FOUND OR invitation.expires_at <= clock_timestamp() THEN
    RETURN;
  END IF;

  IF signup_email IS NOT NULL THEN
    INSERT INTO crossclause_auth."user" (id, name, email, "emailVerified", "twoFactorEnabled")
      VALUES (recipient, signup_name, email_address, false, false)
      ON CONFLICT (email) DO NOTHING;
    IF NOT FOUND THEN
      RETURN;
    END IF;
    INSERT INTO crossclause_auth.account ("accountId", "providerId", "userId", password, "updatedAt")
      VALUES (recipient::text, 'credential', recipient, credential_hash, now());
    INSERT INTO crossclause.account (account_id, auth_user_id, display_name)
      VALUES (recipient, recipient, signup_name);
  END IF;

  PERFORM set_config('crossclause.actor_id', recipient::text, true);
  PERFORM set_config('crossclause.organisation_id', invitation.organisation_id::text, true);
  INSERT INTO crossclause.membership (organisation_id, account_id, permission_role)
    VALUES (invitation.organisation_id, recipient, invitation.permission_role)
    ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    SELECT member.permission_role INTO existing_permission FROM crossclause.membership AS member
    WHERE member.organisation_id = invitation.organisation_id AND member.account_id = recipient
      AND member.revoked_at IS NULL;
    IF existing_permission IS DISTINCT FROM invitation.permission_role THEN
      RETURN;
    END IF;
  END IF;
  INSERT INTO crossclause.project_grant (organisation_id, project_id, account_id)
    VALUES (invitation.organisation_id, invitation.project_id, recipient)
    ON CONFLICT ON CONSTRAINT project_grant_pkey DO UPDATE SET granted_at = now(), revoked_at = NULL
    WHERE project_grant.revoked_at IS NOT NULL;
  UPDATE crossclause.project_invitation SET accepted_at = now(), accepted_by = recipient
    WHERE invitation_id = invitation.invitation_id;
  RETURN QUERY SELECT invitation.organisation_id, invitation.project_id;
END;
$redeem$;

REVOKE ALL ON FUNCTION crossclause.invitation_allows_signup(bytea, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION crossclause.redeem_project_invitation(bytea, uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION crossclause.invitation_allows_signup(bytea, text) TO crossclause_app;
GRANT EXECUTE ON FUNCTION crossclause.redeem_project_invitation(bytea, uuid, text, text, text) TO crossclause_app;
