import assert from "node:assert/strict";
import test from "node:test";
import { buildReleaseDiff } from "../app/workspace/review-package-data.js";
import { buildReviewPackageData } from "../app/workspace/review-package-data.js";
import { buildReviewPackageArtifacts } from "../app/workspace/review-package-export.js";

const previous = {
  versionLabel: "2.0",
  obligations: [{ key: "architecture_design", title: "Architecture", section: "Annex XI 1.2(b)", status: "in_progress", assigneeSubject: "editor-a", blockers: ["evidence_missing"], claims: [{ claimId: "arch-claim" }] }],
  documents: [{ versionNumber: 1, status: "approved", content: { markdown: "Architecture claim." }, claims: [{ claimId: "arch-claim", claimText: "Architecture claim.", section: "Architecture" }], evidence: [], availableEvidence: [], collaboration: { signoffHistory: [{ roleKey: "legal", actorSubject: "counsel-a", rationale: "Prior review", signedAt: "2026-11-01T00:00:00.000Z" }] }, audit: [{ action: "approve", comment: "Prior rationale", occurredAt: "2026-11-01T00:00:00.000Z" }] }],
};
const current = {
  versionLabel: "2.1",
  obligations: [{ key: "architecture_design", title: "Architecture", section: "Annex XI 1.2(b)", status: "ready_for_review", assigneeSubject: "reviewer-a", claimCount: 1, evidenceCount: 1, evidenceFileCount: 1, blockers: [], claims: [{ claimId: "arch-claim" }] }],
  documents: [{ versionNumber: 2, status: "approved", content: { markdown: "Architecture claim." }, claims: [{ claimId: "arch-claim", claimText: "Architecture claim.", section: "Architecture" }], evidence: [{ claimId: "arch-claim", evidenceId: "evidence-1", sourceName: "Architecture note", sourceLocation: "Section 2", reviewStatus: "reviewed", files: [{ id: "file-1", fileName: "architecture.pdf", mimeType: "application/pdf", byteSize: 24, sha256: "a".repeat(64), uploadedBySubject: "editor-a", uploadedAt: "2026-11-29T10:00:00.000Z", storageKey: "must-never-export" }] }], availableEvidence: [], collaboration: { tasks: [{ id: "task-1", targetType: "claim", targetId: "arch-claim", assigneeSubject: "reviewer-a", status: "signed_off", dueOn: "2026-12-01", createdAt: "2026-11-28T00:00:00.000Z", updatedAt: "2026-11-30T00:00:00.000Z" }], comments: [{ id: "comment-1", targetType: "claim", targetId: "arch-claim", parentCommentId: null, body: "Source verified", blocking: true, resolutionStatus: "resolved", createdBySubject: "reviewer-a", createdAt: "2026-11-29T00:00:00.000Z", resolvedBySubject: "reviewer-a", resolvedAt: "2026-11-30T00:00:00.000Z" }], requirements: [{ roleKey: "legal", requiredCount: 1, signoffs: [{ actorSubject: "counsel-a", rationale: "Reviewed updated source", signedAt: "2026-11-30T00:00:00.000Z" }] }], signoffHistory: [{ roleKey: "legal", actorSubject: "counsel-a", rationale: "Reviewed updated source", signedAt: "2026-11-30T00:00:00.000Z" }, { roleKey: "technical", actorSubject: "engineer-a", rationale: "Reviewed architecture", signedAt: "2026-11-30T01:00:00.000Z" }] }, audit: [{ action: "approve", comment: "Updated rationale after checksum review", occurredAt: "2026-11-30T00:00:00.000Z" }] }],
};

test("release review package includes obligation readiness and a safe evidence file manifest", () => {
  const document = current.documents[0];
  const data = buildReviewPackageData({
    workspaceName: "Synthetic Org",
    model: { name: "Northstar", providerName: "Example" },
    version: { versionLabel: current.versionLabel, releaseDate: "2026-11-30" },
    document,
    obligations: current.obligations,
    previousRelease: previous,
  });

  assert.deepEqual(data.obligationReadiness.statusCounts, { missing: 0, in_progress: 0, ready_for_review: 1, approved: 0 });
  assert.equal(data.obligationReadiness.sections[0].section, "Annex XI 1.2(b)");
  assert.equal(data.obligationReadiness.items[0].assignee, "reviewer-a");
  assert.deepEqual(data.obligationReadiness.openBlockers, []);
  assert.equal(data.evidenceFileManifest.length, 1);
  assert.equal(data.reviewCollaboration.tasks[0].status, "signed_off");
  assert.equal(data.reviewCollaboration.comments[0].resolutionStatus, "resolved");
  assert.equal(data.reviewCollaboration.requirements[0].signoffs[0].actorSubject, "counsel-a");
  assert.equal(data.releaseDiff.signoffsAdded.length, 2);
  assert.equal(data.releaseDiff.signoffsRemoved.length, 1);
  assert.ok(data.releaseDiff.signoffsAdded.some((item) => item.roleKey === "technical"));
  assert.deepEqual(data.evidenceFileManifest[0], {
    fileId: "file-1", evidenceId: "evidence-1", sourceName: "Architecture note", fileName: "architecture.pdf", mimeType: "application/pdf", byteSize: 24, sha256: "a".repeat(64), uploadedBy: "editor-a", uploadedAt: "2026-11-29T10:00:00.000Z", linkedClaimIds: ["arch-claim"], linkedObligationKeys: ["architecture_design"],
  });
  assert.equal(JSON.stringify(data).includes("must-never-export"), false);
  assert.equal(JSON.stringify(data).includes("storageKey"), false);
});

test("release diff identifies obligation, file, and approval rationale changes", () => {
  const diff = buildReleaseDiff(previous, current);
  assert.deepEqual(diff.obligationStatusChanges, [{ key: "architecture_design", from: "in_progress", to: "ready_for_review" }]);
  assert.equal(diff.evidenceFilesAdded.length, 1);
  assert.equal(diff.evidenceFilesAdded[0].fileName, "architecture.pdf");
  assert.equal(diff.evidenceFilesRemoved.length, 0);
  assert.equal(diff.approvalRationale.previous, "Prior rationale");
  assert.equal(diff.approvalRationale.current, "Updated rationale after checksum review");
  assert.equal(diff.approvalRationale.changed, true);
});

test("review package download artifacts contain the saved Markdown and safe JSON manifest", () => {
  const data = buildReviewPackageData({
    workspaceName: "Synthetic Org",
    model: { name: "Northstar / Foundation", providerName: "Example" },
    version: { versionLabel: "2.1", releaseDate: "2026-11-30" },
    document: current.documents[0],
    obligations: current.obligations,
    previousRelease: previous,
  });
  const artifacts = buildReviewPackageArtifacts(data, "2026-12-02T00:00:00.000Z");
  assert.deepEqual(artifacts.map(({ filename, mimeType }) => ({ filename, mimeType })), [
    { filename: "JurisAI_Northstar_Foundation_v2.1_Annex_XI_v2_review.md", mimeType: "text/markdown;charset=utf-8" },
    { filename: "JurisAI_Northstar_Foundation_v2.1_Annex_XI_v2_manifest.json", mimeType: "application/json;charset=utf-8" },
  ]);
  assert.match(artifacts[0].content, /# Annex XI Review Package/);
  assert.match(artifacts[0].content, /## Annex XI obligation readiness/);
  assert.match(artifacts[0].content, /SHA-256/);
  assert.match(artifacts[0].content, /Multi-reviewer sign-off history/);
  assert.match(artifacts[0].content, /Updated rationale after checksum review/);
  const manifest = JSON.parse(artifacts[1].content);
  assert.equal(manifest.exportedAt, "2026-12-02T00:00:00.000Z");
  assert.equal(manifest.evidenceFileManifest[0].fileName, "architecture.pdf");
  assert.equal(JSON.stringify(manifest).includes("must-never-export"), false);
  assert.equal(JSON.stringify(manifest).includes("storageKey"), false);
});

test("release exports label Annex XII and Annex IV drafts by their selected template type", () => {
  for (const [documentType, label] of [["annex_xii", "Annex_XII"], ["annex_iv", "Annex_IV"]]) {
    const data = buildReviewPackageData({
      workspaceName: "Synthetic Org",
      model: { name: "Northstar", providerName: "Example" },
      version: { versionLabel: "2.1" },
      document: { ...current.documents[0], documentType },
      obligations: current.obligations,
    });
    const artifacts = buildReviewPackageArtifacts(data, "2026-12-02T00:00:00.000Z");
    assert.match(artifacts[0].filename, new RegExp(label));
    assert.match(artifacts[0].content, new RegExp(`# ${label.replace("_", " ")} Review Package`));
    assert.equal(data.document.type, documentType);
  }
});
