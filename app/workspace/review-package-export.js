function safeFilename(value) {
  return String(value ?? "model").normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "model";
}

function quoteText(value) {
  return String(value ?? "").split(/\r?\n/).map((line) => `> ${line}`).join("\n");
}

function createReviewMarkdown(packageData, exportedAt) {
  const { workspace, model, document: savedDocument, evidenceSummary, obligationReadiness, evidenceFileManifest, releaseDiff, claims, unlinkedVersionEvidence, reviewHistory, reviewCollaboration, exportNotice } = packageData;
  const packLabel = ({ annex_xi: "Annex XI", annex_xii: "Annex XII", annex_iv: "Annex IV" })[savedDocument.type] ?? "AI Act Technical File";
  const lines = [
    `# ${packLabel} Review Package`, "", `Exported: ${exportedAt}`, `Workspace: ${workspace.name}`,
    `Model: ${model.name}${model.providerName ? ` (${model.providerName})` : ""}`,
    `Model version: ${model.versionLabel}${model.releaseDate ? ` · released ${model.releaseDate}` : ""}`,
    `Draft: ${packLabel} v${savedDocument.versionNumber} · status: ${savedDocument.status.replaceAll("_", " ")}`,
    `Draft created: ${savedDocument.createdAt ?? "Unknown"}`,
    `Generation provider/model: ${savedDocument.generatedWith.provider ?? "Unknown"} / ${savedDocument.generatedWith.providerModel ?? "Unknown"}`,
    `Prompt version: ${savedDocument.generatedWith.promptVersion ?? "Unknown"}`,
    `Generated at: ${savedDocument.generatedWith.generatedAt ?? "Unknown"}`, "",
    "> Review snapshot only. This package does not certify evidence completeness, factual accuracy, or legal compliance.",
    "", "## Evidence coverage", "", `- Candidate claims: ${evidenceSummary.total}`,
    `- Claims with reviewed evidence: ${evidenceSummary.reviewed}`,
    `- Claims needing evidence: ${evidenceSummary.needsEvidence}`,
    `- Claims with evidence awaiting review: ${evidenceSummary.notReviewed}`,
    `- Claims with conflicting evidence: ${evidenceSummary.conflicting}`, "",
    `## ${packLabel} obligation readiness`, "",
    ...Object.entries(obligationReadiness.statusCounts).map(([status, count]) => `- ${status.replaceAll("_", " ")}: ${count}`),
    `- Open blockers: ${obligationReadiness.openBlockers.length}`, "",
  ];
  for (const item of obligationReadiness.items) lines.push(`- ${item.key} · ${item.section} · ${item.status.replaceAll("_", " ")} · assignee: ${item.assignee ?? "Unassigned"}${item.blockers.length ? ` · blockers: ${item.blockers.join(", ")}` : ""}`);
  lines.push("", "## Attached evidence file manifest", "");
  if (evidenceFileManifest.length) {
    for (const file of evidenceFileManifest) lines.push(`- ${file.fileName} · ${file.mimeType} · ${file.byteSize} bytes · SHA-256 ${file.sha256} · uploaded by ${file.uploadedBy ?? "Unknown"} at ${file.uploadedAt ?? "Unknown"} · claims: ${file.linkedClaimIds.join(", ") || "none"} · obligations: ${file.linkedObligationKeys.join(", ") || "none"}`);
  } else lines.push("No attached evidence files were present in this snapshot.");
  lines.push("", "## Release-to-release changes", "");
  if (releaseDiff) {
    lines.push(`Compared ${releaseDiff.fromVersion} → ${releaseDiff.toVersion}.`, `- Obligation status changes: ${releaseDiff.obligationStatusChanges.length}`, `- Evidence files added: ${releaseDiff.evidenceFilesAdded.length}`, `- Evidence files removed: ${releaseDiff.evidenceFilesRemoved.length}`, `- Approval rationale changed: ${releaseDiff.approvalRationale.changed ? "yes" : "no"}`);
    for (const change of releaseDiff.obligationStatusChanges) lines.push(`- ${change.key}: ${change.from ?? "not present"} → ${change.to ?? "not present"}`);
    for (const file of releaseDiff.evidenceFilesAdded) lines.push(`- File added: ${file.fileName} · SHA-256 ${file.sha256}`);
    for (const file of releaseDiff.evidenceFilesRemoved) lines.push(`- File removed: ${file.fileName} · SHA-256 ${file.sha256}`);
    for (const signoff of releaseDiff.signoffsAdded) lines.push(`- Sign-off added: ${signoff.roleKey} · ${signoff.actorSubject} · ${signoff.rationale}`);
    for (const signoff of releaseDiff.signoffsRemoved) lines.push(`- Sign-off removed: ${signoff.roleKey} · ${signoff.actorSubject} · ${signoff.rationale}`);
    lines.push(`- Prior approval rationale: ${releaseDiff.approvalRationale.previous ?? "None"}`, `- Current approval rationale: ${releaseDiff.approvalRationale.current ?? "None"}`);
  } else lines.push("No earlier release is available for comparison.");
  lines.push("", "## Multi-reviewer sign-off history", "");
  if (reviewCollaboration?.requirements?.length) {
    for (const requirement of reviewCollaboration.requirements) {
      lines.push(`- ${requirement.roleKey}: ${requirement.signoffs.length}/${requirement.requiredCount} required sign-offs`);
      for (const signoff of requirement.signoffs) lines.push(`  - ${signoff.actorSubject} · ${signoff.signedAt ?? "Unknown time"} · ${signoff.rationale}`);
    }
  } else lines.push("No sign-off quorum was configured.");
  for (const task of reviewCollaboration?.tasks ?? []) lines.push(`- Task ${task.targetType}:${task.targetId} · ${task.status} · ${task.assigneeSubject} · due ${task.dueOn ?? "unscheduled"}`);
  for (const comment of reviewCollaboration?.comments ?? []) lines.push(`- Comment ${comment.targetType}:${comment.targetId} · ${comment.resolutionStatus}${comment.blocking ? " · blocking" : ""} · ${comment.body}`);
  lines.push("", "## Claim register", "");
  if (!claims.length) lines.push("No claim records are attached to this draft.", "");
  for (const claim of claims) {
    lines.push(`### ${claim.section} · ${claim.evidenceStatus.replaceAll("_", " ")}`, "", quoteText(claim.text), "");
    const references = [...claim.embeddedEvidence.map((item) => ({ ...item, kind: "draft map" })), ...claim.linkedEvidence.map((item) => ({ ...item, kind: "review link" }))];
    if (claim.draftSource) lines.push(`Draft location: lines ${claim.draftSource.startLine}–${claim.draftSource.endLine}`);
    if (references.length) {
      for (const item of references) {
        lines.push(`- ${item.kind}: ${item.sourceName}${item.location ? ` · ${item.location}` : ""} · ${item.reviewStatus}`);
        for (const event of item.history ?? []) if (event.comment) lines.push(`  - ${event.action.replaceAll("_", " ")}: ${event.comment}`);
      }
    } else lines.push("- No evidence reference is attached.");
    lines.push("");
  }
  lines.push("## Unlinked model-version evidence", "");
  if (unlinkedVersionEvidence.length) {
    for (const item of unlinkedVersionEvidence) lines.push(`- ${item.sourceName} · ${item.location || "location missing"} · ${item.reviewStatus}${item.sourceType ? ` · ${item.sourceType}` : ""}`);
  } else lines.push("No unlinked evidence records were present in this snapshot.");
  lines.push("", "## Document review history", "");
  if (reviewHistory.length) {
    for (const event of reviewHistory) {
      lines.push(`- ${event.occurredAt ?? "Unknown time"} · ${event.action.replaceAll("_", " ")}${event.fromStatus || event.toStatus ? ` · ${event.fromStatus ?? "—"} → ${event.toStatus ?? "—"}` : ""}`);
      if (event.comment) lines.push(`  - Feedback: ${event.comment}`);
    }
  } else lines.push("No document review history is available.");
  lines.push("", `## Original ${packLabel} draft`, "", savedDocument.markdown, "", "---", "", exportNotice, "");
  return lines.join("\n");
}

export function buildReviewPackageArtifacts(packageData, exportedAt = new Date().toISOString()) {
  const docLabel = ({ annex_xi: "Annex_XI", annex_xii: "Annex_XII", annex_iv: "Annex_IV" })[packageData.document.type] ?? "Technical_File";
  const base = `JurisAI_${safeFilename(packageData.model.name)}_v${safeFilename(packageData.model.versionLabel)}_${docLabel}_v${packageData.document.versionNumber}`;
  return [
    { filename: `${base}_review.md`, mimeType: "text/markdown;charset=utf-8", content: createReviewMarkdown(packageData, exportedAt) },
    { filename: `${base}_manifest.json`, mimeType: "application/json;charset=utf-8", content: JSON.stringify({ ...packageData, exportedAt }, null, 2) },
  ];
}
