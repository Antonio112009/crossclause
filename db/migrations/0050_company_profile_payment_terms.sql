-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.company_profile_version
  ADD COLUMN payment_terms text NOT NULL DEFAULT '' CHECK (char_length(payment_terms) <= 800);

GRANT INSERT (payment_terms) ON crossclause.company_profile_version TO crossclause_app;
