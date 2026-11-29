CREATE TYPE organization_role AS ENUM ('owner', 'editor', 'reviewer', 'viewer');

CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(160) NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  created_by_subject varchar(255) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organization_memberships (
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  user_subject varchar(255) NOT NULL,
  role organization_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_subject)
);

CREATE INDEX organization_memberships_user_subject_idx
  ON organization_memberships (user_subject, organization_id);

CREATE TABLE models (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  name varchar(200) NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  provider_name varchar(200),
  created_by_subject varchar(255) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id)
);

CREATE INDEX models_organization_created_idx
  ON models (organization_id, created_at DESC);

CREATE TABLE model_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  model_id uuid NOT NULL,
  version_label varchar(120) NOT NULL CHECK (length(trim(version_label)) BETWEEN 1 AND 120),
  release_date date,
  created_by_subject varchar(255) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (model_id, version_label),
  FOREIGN KEY (organization_id, model_id)
    REFERENCES models (organization_id, id) ON DELETE CASCADE
);
