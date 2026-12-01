ALTER TABLE document_claims
  ADD COLUMN origin varchar(32) NOT NULL DEFAULT 'manual'
  CHECK (origin IN ('manual', 'draft_candidate'));
