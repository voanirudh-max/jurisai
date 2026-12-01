"use client";

function safeFilename(value) {
  return String(value ?? "model")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80) || "model";
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function quoteText(value) {
  return String(value ?? "").split(/\r?\n/).map((line) => `> ${line}`).join("\n");
}

function createReviewMarkdown(packageData, exportedAt) {
  const { workspace, model, document: savedDocument, evidenceSummary, obligationReadiness, evidenceFileManifest, releaseDiff, claims, unlinkedVersionEvidence, reviewHistory, reviewCollaboration, exportNotice } = packageData;
  const lines = [
    "# Annex XI Review Package",
    "",
    `Exported: ${exportedAt}`,
    `Workspace: ${workspace.name}`,
    `Model: ${model.name}${model.providerName ? ` (${model.providerName})` : ""}`,
    `Model version: ${model.versionLabel}${model.releaseDate ? ` · released ${model.releaseDate}` : ""}`,
    `Draft: Annex XI v${savedDocument.versionNumber} · status: ${savedDocument.status.replaceAll("_", " ")}`,
    `Draft created: ${savedDocument.createdAt ?? "Unknown"}`,
    `Generation provider/model: ${savedDocument.generatedWith.provider ?? "Unknown"} / ${savedDocument.generatedWith.providerModel ?? "Unknown"}`,
    `Prompt version: ${savedDocument.generatedWith.promptVersion ?? "Unknown"}`,
    `Generated at: ${savedDocument.generatedWith.generatedAt ?? "Unknown"}`,
    "",
    "> Review snapshot only. This package does not certify evidence completeness, factual accuracy, or legal compliance.",
    "",
    "## Evidence coverage",
    "",
    `- Candidate claims: ${evidenceSummary.total}`,
    `- Claims with reviewed evidence: ${evidenceSummary.reviewed}`,
    `- Claims needing evidence: ${evidenceSummary.needsEvidence}`,
    `- Claims with evidence awaiting review: ${evidenceSummary.notReviewed}`,
    `- Claims with conflicting evidence: ${evidenceSummary.conflicting}`,
    "",
    "## Annex XI obligation readiness",
    "",
    ...Object.entries(obligationReadiness.statusCounts).map(([status, count]) => `- ${status.replaceAll("_", " ")}: ${count}`),
    `- Open blockers: ${obligationReadiness.openBlockers.length}`,
    "",
  ];

  for (const item of obligationReadiness.items) {
    lines.push(`- ${item.key} · ${item.section} · ${item.status.replaceAll("_", " ")} · assignee: ${item.assignee ?? "Unassigned"}${item.blockers.length ? ` · blockers: ${item.blockers.join(", ")}` : ""}`);
  }

  lines.push("", "## Attached evidence file manifest", "");
  if (evidenceFileManifest.length) {
    for (const file of evidenceFileManifest) {
      lines.push(`- ${file.fileName} · ${file.mimeType} · ${file.byteSize} bytes · SHA-256 ${file.sha256} · uploaded by ${file.uploadedBy ?? "Unknown"} at ${file.uploadedAt ?? "Unknown"} · claims: ${file.linkedClaimIds.join(", ") || "none"} · obligations: ${file.linkedObligationKeys.join(", ") || "none"}`);
    }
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

  lines.push(
    "",
    "## Claim register",
    "",
  );

  if (!claims.length) lines.push("No claim records are attached to this draft.", "");
  for (const claim of claims) {
    lines.push(`### ${claim.section} · ${claim.evidenceStatus.replaceAll("_", " ")}`, "", quoteText(claim.text), "");
    const references = [
      ...claim.embeddedEvidence.map((item) => ({ ...item, kind: "draft map" })),
      ...claim.linkedEvidence.map((item) => ({ ...item, kind: "review link" })),
    ];
    if (claim.draftSource) lines.push(`Draft location: lines ${claim.draftSource.startLine}–${claim.draftSource.endLine}`);
    if (references.length) {
      for (const item of references) {
        lines.push(`- ${item.kind}: ${item.sourceName}${item.location ? ` · ${item.location}` : ""} · ${item.reviewStatus}`);
        for (const event of item.history ?? []) {
          if (event.comment) lines.push(`  - ${event.action.replaceAll("_", " ")}: ${event.comment}`);
        }
      }
    } else {
      lines.push("- No evidence reference is attached.");
    }
    lines.push("");
  }

  lines.push("## Unlinked model-version evidence", "");
  if (unlinkedVersionEvidence.length) {
    for (const item of unlinkedVersionEvidence) {
      lines.push(`- ${item.sourceName} · ${item.location || "location missing"} · ${item.reviewStatus}${item.sourceType ? ` · ${item.sourceType}` : ""}`);
    }
  } else {
    lines.push("No unlinked evidence records were present in this snapshot.");
  }

  lines.push("", "## Document review history", "");
  if (reviewHistory.length) {
    for (const event of reviewHistory) {
      lines.push(`- ${event.occurredAt ?? "Unknown time"} · ${event.action.replaceAll("_", " ")}${event.fromStatus || event.toStatus ? ` · ${event.fromStatus ?? "—"} → ${event.toStatus ?? "—"}` : ""}`);
      if (event.comment) lines.push(`  - Feedback: ${event.comment}`);
    }
  } else {
    lines.push("No document review history is available.");
  }

  lines.push("", "## Original Annex XI draft", "", savedDocument.markdown, "", "---", "", exportNotice, "");
  return lines.join("\n");
}

export function ReviewPackageDownload({ packageData }) {
  const base = `JurisAI_${safeFilename(packageData.model.name)}_v${safeFilename(packageData.model.versionLabel)}_Annex_XI_v${packageData.document.versionNumber}`;
  function downloadMarkdown() {
    const exportedAt = new Date().toISOString();
    downloadFile(`${base}_review.md`, createReviewMarkdown(packageData, exportedAt), "text/markdown;charset=utf-8");
  }
  function downloadManifest() {
    const exportedAt = new Date().toISOString();
    downloadFile(`${base}_manifest.json`, JSON.stringify({ ...packageData, exportedAt }, null, 2), "application/json;charset=utf-8");
  }

  return (
    <section className="mt-3 rounded-md border border-hairline bg-bg p-3" aria-label="Download review package">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-ink">Export this saved draft</h3>
          <p className="mt-1 max-w-xl text-xs leading-5 text-muted">The review package preserves the draft, claim evidence status, review notes, and version details. Raw generation answers are excluded.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={downloadMarkdown} className="rounded-md bg-accent px-3 py-2 text-xs font-semibold text-white">
            Download review package
          </button>
          <button type="button" onClick={downloadManifest} className="rounded-md border border-hairline px-3 py-2 text-xs font-medium text-ink">
            Download JSON manifest
          </button>
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-5 text-dim">These files contain the saved draft and review metadata. Store and share them according to your organization’s data-handling rules. They are workflow records, not legal advice or proof of compliance.</p>
    </section>
  );
}
