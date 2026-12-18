-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.company_profile_version
  ADD COLUMN vat_number text NOT NULL DEFAULT '' CHECK (char_length(vat_number) <= 80);

GRANT INSERT (vat_number) ON crossclause.company_profile_version TO crossclause_app;
