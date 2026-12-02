import { sql } from "drizzle-orm";
import {
  foreignKey,
  boolean,
  date,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  text,
} from "drizzle-orm/pg-core";

export const organizationRole = pgEnum("organization_role", ["owner", "editor", "reviewer", "viewer"]);
export const documentType = pgEnum("document_type", ["annex_xi", "annex_xii", "annex_iv", "model_card", "risk_assessment"]);
export const documentStatus = pgEnum("document_status", ["draft", "in_review", "changes_requested", "approved", "superseded"]);
export const evidenceReviewStatus = pgEnum("evidence_review_status", ["unreviewed", "reviewed", "conflicting"]);
export const obligationStatus = pgEnum("obligation_status", ["missing", "in_progress", "ready_for_review", "approved"]);

export const organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  createdBySubject: varchar("created_by_subject", { length: 255 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const organizationMemberships = pgTable(
  "organization_memberships",
  {
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    userSubject: varchar("user_subject", { length: 255 }).notNull(),
    role: organizationRole("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.userSubject] }),
  ],
);

export const models = pgTable(
  "models",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 200 }).notNull(),
    providerName: varchar("provider_name", { length: 200 }),
    createdBySubject: varchar("created_by_subject", { length: 255 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("models_organization_id_id_unique").on(table.organizationId, table.id)],
);

export const modelVersions = pgTable(
  "model_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    modelId: uuid("model_id").notNull(),
    versionLabel: varchar("version_label", { length: 120 }).notNull(),
    releaseDate: date("release_date", { mode: "date" }),
    templatePackId: varchar("template_pack_id", { length: 80 }),
    createdBySubject: varchar("created_by_subject", { length: 255 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("model_versions_model_version_unique").on(table.modelId, table.versionLabel),
    unique("model_versions_org_model_id_unique").on(table.organizationId, table.modelId, table.id),
    foreignKey({
      columns: [table.organizationId, table.modelId],
      foreignColumns: [models.organizationId, models.id],
      name: "model_versions_org_model_fk",
    }).onDelete("cascade"),
  ],
);

export const documentVersions = pgTable(
  "document_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    modelId: uuid("model_id").notNull(),
    modelVersionId: uuid("model_version_id").notNull(),
    documentType: documentType("document_type").notNull(),
    versionNumber: integer("version_number").notNull(),
    status: documentStatus("status").notNull().default("draft"),
    content: jsonb("content").$type<Record<string, unknown>>().notNull(),
    generationMetadata: jsonb("generation_metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdBySubject: varchar("created_by_subject", { length: 255 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("document_versions_sequence_unique").on(table.organizationId, table.modelId, table.modelVersionId, table.documentType, table.versionNumber),
    unique("document_versions_org_model_version_id_unique").on(table.organizationId, table.modelId, table.modelVersionId, table.id),
    foreignKey({
      columns: [table.organizationId, table.modelId],
      foreignColumns: [models.organizationId, models.id],
      name: "document_versions_org_model_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.organizationId, table.modelId, table.modelVersionId],
      foreignColumns: [modelVersions.organizationId, modelVersions.modelId, modelVersions.id],
      name: "document_versions_org_model_version_fk",
    }).onDelete("cascade"),
  ],
);

export const evidenceItems = pgTable(
  "evidence_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    modelId: uuid("model_id").notNull(),
    modelVersionId: uuid("model_version_id").notNull(),
    sourceName: varchar("source_name", { length: 200 }).notNull(),
    sourceLocation: varchar("source_location", { length: 240 }).notNull(),
    sourceType: varchar("source_type", { length: 32 }).notNull().default("manual_reference"),
    sourceValue: text("source_value"),
    reviewStatus: evidenceReviewStatus("review_status").notNull().default("unreviewed"),
    createdBySubject: varchar("created_by_subject", { length: 255 }).notNull(),
    reviewedBySubject: varchar("reviewed_by_subject", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  },
  (table) => [
    unique("evidence_items_org_model_version_id_unique").on(table.organizationId, table.modelId, table.modelVersionId, table.id),
    foreignKey({
      columns: [table.organizationId, table.modelId, table.modelVersionId],
      foreignColumns: [modelVersions.organizationId, modelVersions.modelId, modelVersions.id],
      name: "evidence_items_model_version_fk",
    }).onDelete("cascade"),
  ],
);

export const evidenceFiles = pgTable(
  "evidence_files",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    modelId: uuid("model_id").notNull(),
    modelVersionId: uuid("model_version_id").notNull(),
    evidenceId: uuid("evidence_id").notNull(),
    fileName: varchar("file_name", { length: 200 }).notNull(),
    mimeType: varchar("mime_type", { length: 127 }).notNull(),
    byteSize: integer("byte_size").notNull(),
    sha256: varchar("sha256", { length: 64 }).notNull(),
    storageKey: varchar("storage_key", { length: 200 }).notNull(),
    uploadedBySubject: varchar("uploaded_by_subject", { length: 255 }).notNull(),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).defaultNow().notNull(),
    deletedBySubject: varchar("deleted_by_subject", { length: 255 }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    purgedBySubject: varchar("purged_by_subject", { length: 255 }),
    purgedAt: timestamp("purged_at", { withTimezone: true }),
  },
  (table) => [
    unique("evidence_files_scope_id_unique").on(table.organizationId, table.modelId, table.modelVersionId, table.evidenceId, table.id),
    unique("evidence_files_storage_key_unique").on(table.storageKey),
    foreignKey({
      columns: [table.organizationId, table.modelId, table.modelVersionId, table.evidenceId],
      foreignColumns: [evidenceItems.organizationId, evidenceItems.modelId, evidenceItems.modelVersionId, evidenceItems.id],
      name: "evidence_files_evidence_fk",
    }).onDelete("cascade"),
  ],
);

export const evidenceExtractedFacts = pgTable("evidence_extracted_facts", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  modelId: uuid("model_id").notNull(),
  modelVersionId: uuid("model_version_id").notNull(),
  evidenceId: uuid("evidence_id").notNull(),
  fileId: uuid("file_id").notNull(),
  passage: text("passage").notNull(),
  sourceOffset: integer("source_offset").notNull(),
  endOffset: integer("end_offset").notNull(),
  lineNumber: integer("line_number"),
  pageNumber: integer("page_number"),
  sourceSection: varchar("source_section", { length: 240 }),
  obligationKey: varchar("obligation_key", { length: 80 }),
  confidencePermille: integer("confidence_permille").notNull(),
  reviewStatus: varchar("review_status", { length: 16 }).notNull().default("pending"),
  reviewedBySubject: varchar("reviewed_by_subject", { length: 255 }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("evidence_extracted_facts_scope_id_unique").on(table.organizationId, table.modelId, table.modelVersionId, table.id),
  foreignKey({
    columns: [table.organizationId, table.modelId, table.modelVersionId, table.evidenceId, table.fileId],
    foreignColumns: [evidenceFiles.organizationId, evidenceFiles.modelId, evidenceFiles.modelVersionId, evidenceFiles.evidenceId, evidenceFiles.id],
    name: "evidence_extracted_facts_file_fk",
  }).onDelete("cascade"),
]);

export const evidenceDraftSections = pgTable("evidence_draft_sections", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id").notNull(),
  modelId: uuid("model_id").notNull(),
  modelVersionId: uuid("model_version_id").notNull(),
  obligationKey: varchar("obligation_key", { length: 80 }).notNull(),
  content: text("content").notNull(),
  generatedBySubject: varchar("generated_by_subject", { length: 255 }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  unique("evidence_draft_sections_scope_key_unique").on(table.organizationId, table.modelId, table.modelVersionId, table.obligationKey),
  foreignKey({
    columns: [table.organizationId, table.modelId, table.modelVersionId],
    foreignColumns: [modelVersions.organizationId, modelVersions.modelId, modelVersions.id],
    name: "evidence_draft_sections_version_fk",
  }).onDelete("cascade"),
]);

export const evidenceDraftSectionSources = pgTable("evidence_draft_section_sources", {
  organizationId: uuid("organization_id").notNull(),
  modelId: uuid("model_id").notNull(),
  modelVersionId: uuid("model_version_id").notNull(),
  sectionId: uuid("section_id").notNull(),
  factId: uuid("fact_id").notNull(),
  addedBySubject: varchar("added_by_subject", { length: 255 }).notNull(),
  addedAt: timestamp("added_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  primaryKey({ columns: [table.sectionId, table.factId] }),
  foreignKey({
    columns: [table.organizationId, table.modelId, table.modelVersionId, table.sectionId],
    foreignColumns: [evidenceDraftSections.organizationId, evidenceDraftSections.modelId, evidenceDraftSections.modelVersionId, evidenceDraftSections.id],
    name: "evidence_draft_section_sources_section_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [table.organizationId, table.modelId, table.modelVersionId, table.factId],
    foreignColumns: [evidenceExtractedFacts.organizationId, evidenceExtractedFacts.modelId, evidenceExtractedFacts.modelVersionId, evidenceExtractedFacts.id],
    name: "evidence_draft_section_sources_fact_fk",
  }).onDelete("cascade"),
]);

export const reviewTasks = pgTable("review_tasks", {
  id: uuid("id").defaultRandom().primaryKey(), organizationId: uuid("organization_id").notNull(), modelId: uuid("model_id").notNull(), modelVersionId: uuid("model_version_id").notNull(),
  targetType: varchar("target_type", { length: 20 }).notNull(), targetId: varchar("target_id", { length: 120 }).notNull(), assigneeSubject: varchar("assignee_subject", { length: 255 }).notNull(), dueOn: date("due_on", { mode: "string" }),
  status: varchar("status", { length: 24 }).notNull().default("pending"), createdBySubject: varchar("created_by_subject", { length: 255 }).notNull(), updatedBySubject: varchar("updated_by_subject", { length: 255 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const reviewComments = pgTable("review_comments", {
  id: uuid("id").defaultRandom().primaryKey(), organizationId: uuid("organization_id").notNull(), modelId: uuid("model_id").notNull(), modelVersionId: uuid("model_version_id").notNull(), documentId: uuid("document_id").notNull(),
  targetType: varchar("target_type", { length: 20 }).notNull(), targetId: varchar("target_id", { length: 120 }).notNull(), parentCommentId: uuid("parent_comment_id"), body: varchar("body", { length: 2000 }).notNull(), blocking: boolean("blocking").notNull().default(false),
  createdBySubject: varchar("created_by_subject", { length: 255 }).notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), resolutionStatus: varchar("resolution_status", { length: 12 }).notNull().default("open"),
  resolvedBySubject: varchar("resolved_by_subject", { length: 255 }), resolvedAt: timestamp("resolved_at", { withTimezone: true }),
});

export const reviewSignoffRequirements = pgTable("review_signoff_requirements", {
  id: uuid("id").defaultRandom().primaryKey(), organizationId: uuid("organization_id").notNull(), modelId: uuid("model_id").notNull(), modelVersionId: uuid("model_version_id").notNull(), roleKey: varchar("role_key", { length: 80 }).notNull(), requiredCount: integer("required_count").notNull().default(1), configuredBySubject: varchar("configured_by_subject", { length: 255 }).notNull(), configuredAt: timestamp("configured_at", { withTimezone: true }).defaultNow().notNull(),
});

export const reviewSignoffs = pgTable("review_signoffs", {
  id: uuid("id").defaultRandom().primaryKey(), organizationId: uuid("organization_id").notNull(), modelId: uuid("model_id").notNull(), modelVersionId: uuid("model_version_id").notNull(), requirementId: uuid("requirement_id").notNull(), roleKey: varchar("role_key", { length: 80 }).notNull(), actorSubject: varchar("actor_subject", { length: 255 }).notNull(), rationale: varchar("rationale", { length: 2000 }).notNull(), signedAt: timestamp("signed_at", { withTimezone: true }).defaultNow().notNull(),
});

export const organizationRetentionPolicies = pgTable(
  "organization_retention_policies",
  {
    organizationId: uuid("organization_id").primaryKey().references(() => organizations.id, { onDelete: "cascade" }),
    evidenceRetentionDays: integer("evidence_retention_days").notNull().default(30),
    updatedBySubject: varchar("updated_by_subject", { length: 255 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
);

export const documentClaims = pgTable(
  "document_claims",
  {
    organizationId: uuid("organization_id").notNull(),
    modelId: uuid("model_id").notNull(),
    modelVersionId: uuid("model_version_id").notNull(),
    documentId: uuid("document_id").notNull(),
    claimId: varchar("claim_id", { length: 120 }).notNull(),
    claimText: varchar("claim_text", { length: 2000 }).notNull(),
    origin: varchar("origin", { length: 32 }).notNull().default("manual"),
    section: varchar("section", { length: 160 }).notNull(),
    ruleCitation: varchar("rule_citation", { length: 180 }),
    ruleVersion: varchar("rule_version", { length: 80 }),
    createdBySubject: varchar("created_by_subject", { length: 255 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.documentId, table.claimId] }),
    unique("document_claims_scope_claim_unique").on(table.organizationId, table.modelId, table.modelVersionId, table.documentId, table.claimId),
    foreignKey({
      columns: [table.organizationId, table.modelId, table.modelVersionId, table.documentId],
      foreignColumns: [documentVersions.organizationId, documentVersions.modelId, documentVersions.modelVersionId, documentVersions.id],
      name: "document_claims_document_fk",
    }).onDelete("cascade"),
  ],
);

export const workspaceObligations = pgTable(
  "workspace_obligations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    modelId: uuid("model_id").notNull(),
    modelVersionId: uuid("model_version_id").notNull(),
    obligationKey: varchar("obligation_key", { length: 80 }).notNull(),
    sectionLabel: varchar("section_label", { length: 200 }),
    title: varchar("title", { length: 200 }),
    description: varchar("description", { length: 1200 }),
    status: obligationStatus("status").notNull().default("missing"),
    assigneeSubject: varchar("assignee_subject", { length: 255 }),
    updatedBySubject: varchar("updated_by_subject", { length: 255 }).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("workspace_obligations_scope_key_unique").on(table.organizationId, table.modelId, table.modelVersionId, table.obligationKey),
    unique("workspace_obligations_scope_id_unique").on(table.organizationId, table.modelId, table.modelVersionId, table.id),
    foreignKey({
      columns: [table.organizationId, table.modelId, table.modelVersionId],
      foreignColumns: [modelVersions.organizationId, modelVersions.modelId, modelVersions.id],
      name: "workspace_obligations_version_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.organizationId, table.assigneeSubject],
      foreignColumns: [organizationMemberships.organizationId, organizationMemberships.userSubject],
      name: "workspace_obligations_assignee_membership_fk",
    }).onDelete("set null"),
  ],
);

export const obligationClaimLinks = pgTable(
  "obligation_claim_links",
  {
    organizationId: uuid("organization_id").notNull(),
    modelId: uuid("model_id").notNull(),
    modelVersionId: uuid("model_version_id").notNull(),
    obligationId: uuid("obligation_id").notNull(),
    documentId: uuid("document_id").notNull(),
    claimId: varchar("claim_id", { length: 120 }).notNull(),
    linkedBySubject: varchar("linked_by_subject", { length: 255 }).notNull(),
    linkedAt: timestamp("linked_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.obligationId, table.documentId, table.claimId] }),
    foreignKey({
      columns: [table.organizationId, table.modelId, table.modelVersionId, table.obligationId],
      foreignColumns: [workspaceObligations.organizationId, workspaceObligations.modelId, workspaceObligations.modelVersionId, workspaceObligations.id],
      name: "obligation_claim_links_obligation_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.organizationId, table.modelId, table.modelVersionId, table.documentId, table.claimId],
      foreignColumns: [documentClaims.organizationId, documentClaims.modelId, documentClaims.modelVersionId, documentClaims.documentId, documentClaims.claimId],
      name: "obligation_claim_links_claim_fk",
    }).onDelete("cascade"),
  ],
);

export const documentClaimEvidence = pgTable(
  "document_claim_evidence",
  {
    organizationId: uuid("organization_id").notNull(),
    modelId: uuid("model_id").notNull(),
    modelVersionId: uuid("model_version_id").notNull(),
    documentId: uuid("document_id").notNull(),
    claimId: varchar("claim_id", { length: 120 }).notNull(),
    evidenceId: uuid("evidence_id").notNull(),
    linkedBySubject: varchar("linked_by_subject", { length: 255 }).notNull(),
    linkedAt: timestamp("linked_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.documentId, table.claimId, table.evidenceId] }),
    foreignKey({
      columns: [table.organizationId, table.modelId, table.modelVersionId, table.documentId, table.claimId],
      foreignColumns: [documentClaims.organizationId, documentClaims.modelId, documentClaims.modelVersionId, documentClaims.documentId, documentClaims.claimId],
      name: "document_claim_evidence_claim_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.organizationId, table.modelId, table.modelVersionId, table.evidenceId],
      foreignColumns: [evidenceItems.organizationId, evidenceItems.modelId, evidenceItems.modelVersionId, evidenceItems.id],
      name: "document_claim_evidence_evidence_fk",
    }).onDelete("cascade"),
  ],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    actorSubject: varchar("actor_subject", { length: 255 }).notNull(),
    action: varchar("action", { length: 80 }).notNull(),
    entityType: varchar("entity_type", { length: 80 }).notNull(),
    entityId: uuid("entity_id").notNull(),
    fromStatus: documentStatus("from_status"),
    toStatus: documentStatus("to_status"),
    comment: varchar("comment", { length: 2000 }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("audit_events_org_id_unique").on(table.organizationId, table.id)],
);

export const workspaceInvitations = pgTable(
  "workspace_invitations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    emailNormalized: varchar("email_normalized", { length: 320 }).notNull(),
    role: organizationRole("role").notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    invitedBySubject: varchar("invited_by_subject", { length: 255 }).notNull(),
    acceptedBySubject: varchar("accepted_by_subject", { length: 255 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("workspace_invitations_active_email_unique")
      .on(table.organizationId, table.emailNormalized)
      .where(sql`${table.acceptedAt} IS NULL AND ${table.revokedAt} IS NULL`),
  ],
);
