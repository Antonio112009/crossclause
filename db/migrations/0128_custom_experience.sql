-- SPDX-License-Identifier: AGPL-3.0-only
-- Only the reviewed, reusable scenario joins the organisation's rule history.
-- The description, provider response and any preview remain transient.
ALTER TABLE crossclause.company_experience_rule
  ADD COLUMN custom jsonb,
  ADD COLUMN reviewed boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT company_experience_rule_topic_check,
  DROP CONSTRAINT company_experience_rule_safeguards_check,
  ADD CONSTRAINT company_experience_rule_review CHECK (
    reviewed = (topic = 'custom' AND state IN ('proposed', 'active'))
  ),
  ADD CONSTRAINT company_experience_rule_choices CHECK ((
    (topic IN ('rework', 'payment', 'acceptance', 'termination', 'handover', 'delay')
      AND custom IS NULL AND array_ndims(safeguards) = 1 AND cardinality(safeguards) BETWEEN 1 AND 6
      AND safeguards <@ ARRAY['charge', 'approval', 'deadline', 'notice', 'settlement', 'extension'])
    OR (topic = 'custom' AND jsonb_typeof(custom) = 'object'
      AND custom - ARRAY['title', 'event', 'risk', 'wording', 'triggers', 'criteria'] = '{}'::jsonb
      AND custom::text !~ '[0-9@<>]'
      AND jsonb_typeof(custom->'title') = 'string' AND char_length(custom->>'title') BETWEEN 1 AND 90
      AND jsonb_typeof(custom->'event') = 'string' AND char_length(custom->>'event') BETWEEN 1 AND 300
      AND jsonb_typeof(custom->'risk') = 'string' AND char_length(custom->>'risk') BETWEEN 1 AND 500
      AND jsonb_typeof(custom->'wording') = 'string' AND char_length(custom->>'wording') BETWEEN 1 AND 900
      AND jsonb_typeof(custom->'criteria') = 'array' AND jsonb_array_length(custom->'criteria') BETWEEN 1 AND 3
      AND safeguards = (ARRAY['first', 'second', 'third'])[1:jsonb_array_length(custom->'criteria')])
  ) IS TRUE);

-- Keep the same lock, limits and access policies as catalogue rules. Keys in
-- an existing check must never change meaning by switching the rule family.
CREATE OR REPLACE FUNCTION crossclause.check_experience_transition() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $transition$
DECLARE
  previous crossclause.company_experience_rule%ROWTYPE;
  alternatives jsonb;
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
     OR (NEW.topic = 'custom') <> (previous.topic = 'custom')
     OR (NEW.state = 'paused' AND previous.state <> 'active')
     OR (NEW.state IN ('paused', 'withdrawn') AND (NEW.topic, NEW.scope, NEW.safeguards, NEW.custom)
          IS DISTINCT FROM (previous.topic, previous.scope, previous.safeguards, previous.custom)) THEN
    RETURN NULL;
  END IF;

  IF NEW.topic = 'custom' THEN
    IF EXISTS (SELECT FROM jsonb_array_elements(NEW.custom->'criteria') item
      WHERE (jsonb_typeof(item) = 'object' AND item - ARRAY['question', 'phrases'] = '{}'::jsonb
        AND jsonb_typeof(item->'question') = 'string' AND char_length(item->>'question') BETWEEN 1 AND 200) IS NOT TRUE)
    THEN RAISE check_violation USING MESSAGE = 'Expected scenario questions'; END IF;
    FOR alternatives IN
      SELECT NEW.custom->'triggers'
      UNION ALL SELECT item->'phrases' FROM jsonb_array_elements(NEW.custom->'criteria') item
    LOOP
      IF jsonb_typeof(alternatives) IS DISTINCT FROM 'array' OR jsonb_array_length(alternatives) NOT BETWEEN 1 AND 3
        OR EXISTS (SELECT FROM jsonb_array_elements(alternatives) phrase
          WHERE jsonb_typeof(phrase) <> 'string' OR (phrase #>> '{}') !~ '^[A-Za-z -]{3,64}$')
      THEN RAISE check_violation USING MESSAGE = 'Expected literal scenario phrases'; END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END
$transition$;

GRANT INSERT (custom, reviewed) ON crossclause.company_experience_rule TO crossclause_app;
