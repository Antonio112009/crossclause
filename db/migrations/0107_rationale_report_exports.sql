-- SPDX-License-Identifier: AGPL-3.0-only
ALTER TABLE crossclause.document_export_event
  DROP CONSTRAINT document_export_event_format_check,
  ADD CONSTRAINT document_export_event_format_check CHECK (format IN ('word', 'pdf', 'integrity-report', 'rationale-report'));
