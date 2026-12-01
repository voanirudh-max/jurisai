ALTER TABLE audit_events
  ADD COLUMN comment varchar(2000)
  CONSTRAINT audit_events_comment_not_blank
  CHECK (comment IS NULL OR length(trim(comment)) > 0);
