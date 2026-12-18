-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.project_template
  ADD COLUMN required_fields text[] NOT NULL DEFAULT ARRAY[]::text[]
    CHECK (cardinality(required_fields) <= 11 AND array_position(required_fields, NULL) IS NULL
      AND required_fields <@ ARRAY[
        'ourParty', 'otherParty', 'ourRole', 'transactionType', 'documentLanguage', 'disputeForum',
        'paymentBasis', 'paymentTiming', 'paymentCurrency', 'commercialDates', 'agreedTerms'
      ]::text[]);

GRANT INSERT (required_fields) ON crossclause.project_template TO crossclause_app;
