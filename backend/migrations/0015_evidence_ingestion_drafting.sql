CREATE TABLE evidence_extracted_facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  evidence_id uuid NOT NULL,
  file_id uuid NOT NULL,
  passage text NOT NULL CHECK (length(trim(passage)) BETWEEN 12 AND 2000),
  source_offset integer NOT NULL CHECK (source_offset >= 0),
  end_offset integer NOT NULL CHECK (end_offset > source_offset),
  line_number integer CHECK (line_number > 0),
  page_number integer CHECK (page_number > 0),
  source_section varchar(240),
  obligation_key varchar(80),
  confidence_permille integer NOT NULL CHECK (confidence_permille BETWEEN 0 AND 1000),
  review_status varchar(16) NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'accepted', 'rejected')),
  reviewed_by_subject varchar(255),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, model_id, model_version_id, id),
  FOREIGN KEY (organization_id, model_id, model_version_id, evidence_id, file_id)
    REFERENCES evidence_files (organization_id, model_id, model_version_id, evidence_id, id) ON DELETE CASCADE,
  CHECK ((review_status = 'pending' AND reviewed_by_subject IS NULL AND reviewed_at IS NULL)
    OR (review_status <> 'pending' AND reviewed_by_subject IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE INDEX evidence_extracted_facts_file_idx
  ON evidence_extracted_facts (organization_id, model_version_id, file_id, source_offset);

CREATE TABLE evidence_draft_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  obligation_key varchar(80) NOT NULL,
  content text NOT NULL CHECK (length(trim(content)) BETWEEN 1 AND 24000),
  generated_by_subject varchar(255) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, model_id, model_version_id, obligation_key),
  UNIQUE (organization_id, model_id, model_version_id, id),
  FOREIGN KEY (organization_id, model_id, model_version_id)
    REFERENCES model_versions (organization_id, model_id, id) ON DELETE CASCADE
);

CREATE TABLE evidence_draft_section_sources (
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  model_version_id uuid NOT NULL,
  section_id uuid NOT NULL,
  fact_id uuid NOT NULL,
  added_by_subject varchar(255) NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (section_id, fact_id),
  FOREIGN KEY (organization_id, model_id, model_version_id, section_id)
    REFERENCES evidence_draft_sections (organization_id, model_id, model_version_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, model_id, model_version_id, fact_id)
    REFERENCES evidence_extracted_facts (organization_id, model_id, model_version_id, id) ON DELETE CASCADE
);

ALTER TABLE evidence_extracted_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_extracted_facts FORCE ROW LEVEL SECURITY;
CREATE POLICY evidence_extracted_facts_select_member ON evidence_extracted_facts
  FOR SELECT USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_extracted_facts.organization_id AND membership.user_subject = app_user_subject()));
CREATE POLICY evidence_extracted_facts_insert_editor ON evidence_extracted_facts
  FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_extracted_facts.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')));
CREATE POLICY evidence_extracted_facts_update_reviewer ON evidence_extracted_facts
  FOR UPDATE USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_extracted_facts.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor', 'reviewer')))
  WITH CHECK (reviewed_by_subject = app_user_subject() AND EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_extracted_facts.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor', 'reviewer')));

ALTER TABLE evidence_draft_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_draft_sections FORCE ROW LEVEL SECURITY;
CREATE POLICY evidence_draft_sections_select_member ON evidence_draft_sections
  FOR SELECT USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_draft_sections.organization_id AND membership.user_subject = app_user_subject()));
CREATE POLICY evidence_draft_sections_insert_editor ON evidence_draft_sections
  FOR INSERT WITH CHECK (generated_by_subject = app_user_subject() AND EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_draft_sections.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')));
CREATE POLICY evidence_draft_sections_update_editor ON evidence_draft_sections
  FOR UPDATE USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_draft_sections.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')))
  WITH CHECK (generated_by_subject = app_user_subject() AND EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_draft_sections.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')));
CREATE POLICY evidence_draft_sections_delete_editor ON evidence_draft_sections
  FOR DELETE USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_draft_sections.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')));

ALTER TABLE evidence_draft_section_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence_draft_section_sources FORCE ROW LEVEL SECURITY;
CREATE POLICY evidence_draft_section_sources_select_member ON evidence_draft_section_sources
  FOR SELECT USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_draft_section_sources.organization_id AND membership.user_subject = app_user_subject()));
CREATE POLICY evidence_draft_section_sources_insert_editor ON evidence_draft_section_sources
  FOR INSERT WITH CHECK (added_by_subject = app_user_subject() AND EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_draft_section_sources.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')));
CREATE POLICY evidence_draft_section_sources_delete_editor ON evidence_draft_section_sources
  FOR DELETE USING (EXISTS (SELECT 1 FROM organization_memberships membership
    WHERE membership.organization_id = evidence_draft_section_sources.organization_id AND membership.user_subject = app_user_subject()
      AND membership.role IN ('owner', 'editor')));
