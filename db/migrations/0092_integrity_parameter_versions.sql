-- SPDX-License-Identifier: AGPL-3.0-only
-- Version 1 records the existing check flags and fixed schedule-link selection.
-- Keep the default for older writers and retain the existing row policies.
ALTER TABLE crossclause.integrity_run
  ADD COLUMN parameters_version smallint NOT NULL DEFAULT 1
  CONSTRAINT integrity_run_supported_parameters CHECK (parameters_version = 1);

GRANT SELECT (parameters_version) ON crossclause.integrity_run TO crossclause_app;
