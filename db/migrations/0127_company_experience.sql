-- SPDX-License-Identifier: AGPL-3.0-only
-- The shared library can contain only catalogue selections. The original
-- incident, its authoring project and its contract are deliberately absent.
CREATE TABLE crossclause.company_experience_rule (
  organisation_id uuid NOT NULL,
  rule_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  state text NOT NULL CHECK (state IN ('proposed', 'active', 'paused', 'withdrawn')),
  topic text NOT NULL CHECK (topic IN ('rework', 'payment', 'acceptance', 'termination', 'handover', 'delay')),
  scope text NOT NULL CHECK (scope IN ('all', 'relevant')),
  safeguards text[] NOT NULL CHECK (
    array_ndims(safeguards) = 1 AND cardinality(safeguards) BETWEEN 1 AND 6
    AND safeguards <@ ARRAY['charge', 'approval', 'deadline', 'notice', 'settlement', 'extension']
  ),
  actor_id uuid NOT NULL DEFAULT nullif(current_setting('crossclause.actor_id', true), '')::uuid,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organisation_id, rule_id, version),
  FOREIGN KEY (organisation_id, actor_id) REFERENCES crossclause.membership
);

ALTER TABLE crossclause.company_experience_rule ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.company_experience_rule FORCE ROW LEVEL SECURITY;

CREATE POLICY experience_editor ON crossclause.company_experience_rule FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND EXISTS (SELECT FROM crossclause.project p
      WHERE p.organisation_id = company_experience_rule.organisation_id
        AND crossclause.can_edit_project(p.organisation_id, p.project_id))
  );
CREATE POLICY experience_decision ON crossclause.company_experience_rule AS RESTRICTIVE FOR INSERT TO crossclause_app
  WITH CHECK (
    actor_id = nullif(current_setting('crossclause.actor_id', true), '')::uuid
    AND EXISTS (SELECT FROM crossclause.membership m
      WHERE (m.organisation_id, m.account_id) = (company_experience_rule.organisation_id, company_experience_rule.actor_id)
        AND m.revoked_at IS NULL
        AND (m.permission_role = 'owner' OR (m.permission_role = 'editor' AND state = 'proposed' AND version = 1)))
  );

-- Serialise transitions and the organisation limit against each other. Saves
-- take the shared variant of this lock while applying their snapshot of rules.
CREATE FUNCTION crossclause.check_experience_transition() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $transition$
DECLARE
  previous crossclause.company_experience_rule%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('company-experience:' || NEW.organisation_id::text, 0));
  IF cardinality(NEW.safeguards) <> (SELECT count(DISTINCT item) FROM unnest(NEW.safeguards) item) THEN
    RAISE check_violation USING MESSAGE = 'Expected distinct safeguards';
  END IF;

  SELECT * INTO previous FROM crossclause.company_experience_rule
  WHERE (organisation_id, rule_id) = (NEW.organisation_id, NEW.rule_id) ORDER BY version DESC LIMIT 1;
  IF NOT FOUND THEN
    IF NEW.version <> 1 OR NEW.state NOT IN ('proposed', 'active') OR (
      SELECT count(*) FROM (
        SELECT DISTINCT ON (rule_id) state FROM crossclause.company_experience_rule
        WHERE organisation_id = NEW.organisation_id ORDER BY rule_id, version DESC
      ) latest WHERE state <> 'withdrawn'
    ) >= 32 THEN RETURN NULL; END IF;
  ELSIF NEW.version <> previous.version + 1 OR previous.state = 'withdrawn' OR NEW.state = 'proposed'
     OR (NEW.state = 'paused' AND previous.state <> 'active')
     OR (NEW.state IN ('paused', 'withdrawn') AND (NEW.topic, NEW.scope, NEW.safeguards)
          IS DISTINCT FROM (previous.topic, previous.scope, previous.safeguards)) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END
$transition$;
REVOKE ALL ON FUNCTION crossclause.check_experience_transition() FROM PUBLIC;
CREATE TRIGGER experience_transition BEFORE INSERT ON crossclause.company_experience_rule
  FOR EACH ROW EXECUTE FUNCTION crossclause.check_experience_transition();

GRANT SELECT ON crossclause.company_experience_rule TO crossclause_app;
GRANT INSERT (organisation_id, rule_id, version, state, topic, scope, safeguards)
  ON crossclause.company_experience_rule TO crossclause_app;

-- The evidence is private to editors of the checked contract. At most one
-- version of a given rule can apply to a particular revision.
CREATE TABLE crossclause.contract_experience_check (
  organisation_id uuid NOT NULL,
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  revision integer NOT NULL,
  rule_id uuid NOT NULL,
  version integer NOT NULL,
  status text NOT NULL CHECK (status IN ('matched', 'missing', 'conflict', 'outside', 'failed')),
  missing text[] NOT NULL CHECK (cardinality(missing) <= 6),
  clauses jsonb NOT NULL CHECK (jsonb_typeof(clauses) = 'array' AND jsonb_array_length(clauses) <= 6),
  PRIMARY KEY (organisation_id, project_id, contract_id, revision, rule_id),
  FOREIGN KEY (organisation_id, project_id, contract_id, revision) REFERENCES crossclause.contract_revision,
  FOREIGN KEY (organisation_id, rule_id, version) REFERENCES crossclause.company_experience_rule
);

ALTER TABLE crossclause.contract_experience_check ENABLE ROW LEVEL SECURITY;
ALTER TABLE crossclause.contract_experience_check FORCE ROW LEVEL SECURITY;

CREATE POLICY experience_project ON crossclause.contract_experience_check FOR ALL TO crossclause_app
  USING (
    organisation_id = nullif(current_setting('crossclause.organisation_id', true), '')::uuid
    AND crossclause.can_edit_project(organisation_id, project_id)
  );
CREATE POLICY experience_current_save ON crossclause.contract_experience_check AS RESTRICTIVE FOR INSERT TO crossclause_app
  WITH CHECK (
    EXISTS (SELECT FROM crossclause.contract_revision r
      WHERE (r.organisation_id, r.project_id, r.contract_id, r.revision) =
            (contract_experience_check.organisation_id, contract_experience_check.project_id,
             contract_experience_check.contract_id, contract_experience_check.revision)
        AND r.created_by = nullif(current_setting('crossclause.actor_id', true), '')::uuid
        AND r.created_at = transaction_timestamp())
    AND EXISTS (SELECT FROM crossclause.company_experience_rule rule
      WHERE (rule.organisation_id, rule.rule_id, rule.version) =
            (contract_experience_check.organisation_id, contract_experience_check.rule_id, contract_experience_check.version)
        AND rule.state = 'active' AND contract_experience_check.missing <@ rule.safeguards
        AND NOT EXISTS (SELECT FROM crossclause.company_experience_rule later
          WHERE (later.organisation_id, later.rule_id) = (rule.organisation_id, rule.rule_id)
            AND later.version > rule.version))
  );
GRANT SELECT, INSERT ON crossclause.contract_experience_check TO crossclause_app;

\set project_purge_schema crossclause
\ir ../purge-project-data.sql
\unset project_purge_schema
