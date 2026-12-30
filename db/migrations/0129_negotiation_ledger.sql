-- SPDX-License-Identifier: AGPL-3.0-only
-- Existing grants remain unchanged. Conversation history does not authorise
-- sending the organisation's negotiation history or red lines.
ALTER TABLE crossclause.ai_policy_version
  DROP CONSTRAINT ai_policy_version_fields_check,
  ADD CONSTRAINT ai_policy_version_fields_check CHECK (fields <@ ARRAY['question', 'clause', 'document', 'history', 'negotiation']);

-- Company limits persist independently of the agreement used to edit them.
CREATE TABLE crossclause.negotiation_policy (
  organisation_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  request_id uuid NOT NULL,
  rules jsonb NOT NULL CHECK (jsonb_typeof(rules) = 'array' AND jsonb_array_length(rules) <= 12),
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, version),
  UNIQUE (organisation_id, request_id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.negotiation_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.negotiation_policy FORCE ROW LEVEL SECURITY;
CREATE POLICY negotiation_policy_editor ON crossclause.negotiation_policy FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (SELECT FROM crossclause.project p
      WHERE p.organisation_id = negotiation_policy.organisation_id
        AND crossclause.can_edit_project(p.organisation_id, p.project_id))
  );
CREATE POLICY negotiation_policy_owner ON crossclause.negotiation_policy AS RESTRICTIVE FOR INSERT TO crossclause_app
  WITH CHECK (
    actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (SELECT FROM crossclause.membership m
      WHERE (m.organisation_id, m.account_id) = (negotiation_policy.organisation_id, negotiation_policy.actor_id)
        AND m.revoked_at IS NULL AND m.permission_role = 'owner')
  );

CREATE FUNCTION crossclause.check_negotiation_policy() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $policy$
BEGIN
  -- Also serialises ownership transfers and admission of model requests.
  PERFORM pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || NEW.organisation_id::text, 0));
  IF NEW.version - 1 <> (SELECT coalesce(max(version), 0) FROM crossclause.negotiation_policy
      WHERE organisation_id = NEW.organisation_id) THEN RETURN NULL; END IF;
  IF EXISTS (SELECT FROM jsonb_array_elements(NEW.rules) rule WHERE (
      jsonb_typeof(rule) = 'object' AND rule - ARRAY['kind', 'value'] = '{}'::jsonb
      AND rule->>'kind' IN ('payment', 'protect', 'avoid', 'custom')
      AND jsonb_typeof(rule->'value') = 'string' AND char_length(btrim(rule->>'value')) BETWEEN 1 AND 500
      AND (rule->>'kind' <> 'payment' OR CASE WHEN rule->>'value' ~ '^[1-9][0-9]{0,3}$'
        THEN (rule->>'value')::integer <= 3650 ELSE false END)
    ) IS NOT TRUE)
    OR (SELECT count(*) FROM jsonb_array_elements(NEW.rules) rule WHERE rule->>'kind' = 'payment') > 1
  THEN RAISE check_violation USING MESSAGE = 'Invalid negotiation limits'; END IF;
  RETURN NEW;
END
$policy$;
REVOKE ALL ON FUNCTION crossclause.check_negotiation_policy() FROM PUBLIC;
CREATE TRIGGER check_negotiation_policy BEFORE INSERT ON crossclause.negotiation_policy
  FOR EACH ROW EXECUTE FUNCTION crossclause.check_negotiation_policy();
GRANT SELECT ON crossclause.negotiation_policy TO crossclause_app;
GRANT INSERT (organisation_id, version, request_id, rules) ON crossclause.negotiation_policy TO crossclause_app;

CREATE TABLE crossclause.negotiation_round (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  round_number integer NOT NULL CHECK (round_number > 0),
  request_id uuid NOT NULL,
  revision integer NOT NULL,
  sent integer NOT NULL CHECK (sent <= revision),
  policy_version integer NOT NULL CHECK (policy_version >= 0),
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 200),
  party text NOT NULL CHECK (char_length(btrim(party)) BETWEEN 1 AND 200),
  round_date date NOT NULL CHECK (isfinite(round_date)),
  perspective text NOT NULL CHECK (perspective IN ('supplier', 'client')),
  points jsonb NOT NULL CHECK (jsonb_typeof(points) = 'array' AND jsonb_array_length(points) BETWEEN 1 AND 128),
  reply text NOT NULL CHECK (char_length(reply) <= 24000),
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  actor_name text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, project_id, contract_id, round_number),
  UNIQUE (organisation_id, project_id, contract_id, request_id),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership,
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, project_id, contract_id, sent) REFERENCES crossclause.contract_revision
);

ALTER TABLE crossclause.negotiation_round ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.negotiation_round FORCE ROW LEVEL SECURITY;
CREATE POLICY negotiation_round_editor ON crossclause.negotiation_round FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );

CREATE FUNCTION crossclause.check_negotiation_round() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $round$
BEGIN
  -- Zero identifies the state before an owner first supplied limits.
  PERFORM pg_advisory_xact_lock_shared(hashtextextended('organisation-member-revocation:' || NEW.organisation_id::text, 0));
  PERFORM FROM crossclause.contract
    WHERE (organisation_id, project_id, contract_id, head_revision) =
      (NEW.organisation_id, NEW.project_id, NEW.contract_id, NEW.revision) FOR UPDATE;
  IF NOT FOUND OR NEW.policy_version <> (SELECT coalesce(max(version), 0) FROM crossclause.negotiation_policy
      WHERE organisation_id = NEW.organisation_id)
    OR NEW.round_number - 1 <> (SELECT coalesce(max(round_number), 0) FROM crossclause.negotiation_round
      WHERE (organisation_id, project_id, contract_id) = (NEW.organisation_id, NEW.project_id, NEW.contract_id))
  THEN RETURN NULL; END IF;
  SELECT display_name INTO STRICT NEW.actor_name FROM crossclause.account WHERE account_id = NEW.actor_id;
  IF EXISTS (SELECT FROM jsonb_array_elements(NEW.points) point WHERE (
      jsonb_typeof(point) = 'object' AND point - ARRAY['change', 'clauseId', 'heading', 'original', 'subject',
        'position', 'reason', 'question', 'counter', 'concession', 'agreed'] = '{}'::jsonb
      AND jsonb_typeof(point->'change') = 'object'
      AND (point->'change') - ARRAY['clause', 'kind', 'incoming', 'uncertain'] = '{}'::jsonb
      AND jsonb_typeof(point->'clauseId') IN ('string', 'null')
      AND point->>'position' IN ('', 'accept', 'decline', 'clarify', 'counter')
      AND point->>'concession' IN ('none', 'us', 'them', 'both')
      AND jsonb_typeof(point->'agreed') = 'string' AND char_length(point->>'agreed') <= 2000
    ) IS NOT TRUE)
  THEN RAISE check_violation USING MESSAGE = 'Invalid negotiation point'; END IF;
  RETURN NEW;
END
$round$;
REVOKE ALL ON FUNCTION crossclause.check_negotiation_round() FROM PUBLIC;
CREATE TRIGGER check_negotiation_round BEFORE INSERT ON crossclause.negotiation_round
  FOR EACH ROW EXECUTE FUNCTION crossclause.check_negotiation_round();
GRANT SELECT ON crossclause.negotiation_round TO crossclause_app;
GRANT INSERT (organisation_id, project_id, contract_id, round_number, request_id, revision, sent,
  policy_version, label, party, round_date, perspective, points, reply) ON crossclause.negotiation_round TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
