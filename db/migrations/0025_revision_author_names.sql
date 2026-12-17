-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.contract_revision ADD COLUMN author_name text;

-- The migration role can read and update these rows only while this transaction backfills the new column.
CREATE POLICY revision_author_backfill_account ON crossclause.account
  FOR SELECT TO crossclause_migrator USING (true);
CREATE POLICY revision_author_backfill_select ON crossclause.contract_revision
  FOR SELECT TO crossclause_migrator USING (true);
CREATE POLICY revision_author_backfill_update ON crossclause.contract_revision
  FOR UPDATE TO crossclause_migrator USING (true);

UPDATE crossclause.contract_revision AS revision SET author_name = account.display_name
FROM crossclause.account AS account WHERE account.account_id = revision.created_by;

DROP POLICY revision_author_backfill_update ON crossclause.contract_revision;
DROP POLICY revision_author_backfill_select ON crossclause.contract_revision;
DROP POLICY revision_author_backfill_account ON crossclause.account;

ALTER TABLE crossclause.contract_revision
  ALTER COLUMN author_name SET NOT NULL,
  ADD CONSTRAINT revision_author_name_valid CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 160);

CREATE FUNCTION crossclause.capture_revision_author()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $author$
BEGIN
  SELECT display_name INTO NEW.author_name
  FROM crossclause.account
  WHERE account_id = NEW.created_by;
  RETURN NEW;
END
$author$;

REVOKE ALL ON FUNCTION crossclause.capture_revision_author() FROM PUBLIC;

CREATE TRIGGER revision_capture_author
  BEFORE INSERT ON crossclause.contract_revision
  FOR EACH ROW EXECUTE FUNCTION crossclause.capture_revision_author();
