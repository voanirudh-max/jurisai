import { readEvidenceMap, summarizeEvidenceCoverage } from "./evidence-coverage";
import { buildReleaseDiff, summarizeObligationReadiness } from "./review-package-data";

function normalizeClaimText(value) {
  return typeof value === "string"
    ? value.normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase()
    : "";
}

function claimStatus(claim, evidenceLinks) {
  const linked = evidenceLinks.filter((item) => item.claimId === claim.id);
  if (claim.conflict || linked.some((item) => item.reviewStatus === "conflicting")) return "Conflicting evidence";
  const statuses = [...claim.evidence.map((item) => item.reviewStatus), ...linked.map((item) => item.reviewStatus)];
  if (!statuses.length) return claim.origin === "draft_candidate" ? "Needs evidence" : "Evidence missing";
  if (statuses.every((status) => status === "reviewed")) return "Evidence reviewed";
  return "Evidence not reviewed";
}

function compareClaims(previousDocument, currentDocument) {
  const previousClaims = readEvidenceMap(previousDocument?.content, previousDocument?.claims);
  const currentClaims = readEvidenceMap(currentDocument?.content, currentDocument?.claims);
  const currentByText = new Map();
  for (const claim of currentClaims) {
    const key = normalizeClaimText(claim.text);
    if (!key) continue;
    const bucket = currentByText.get(key) ?? [];
    bucket.push(claim);
    currentByText.set(key, bucket);
  }

  const matchedCurrentIds = new Set();
  const removed = [];
  for (const claim of previousClaims) {
    const bucket = currentByText.get(normalizeClaimText(claim.text));
    const match = bucket?.find((candidate) => !matchedCurrentIds.has(candidate.id));
    if (match) matchedCurrentIds.add(match.id);
    else removed.push(claim);
  }
  const added = currentClaims.filter((claim) => !matchedCurrentIds.has(claim.id));
  return { previousClaims, currentClaims, added, removed };
}

function ClaimChanges({ title, claims, evidenceLinks, emptyText, tone }) {
  return (
    <section>
      <h4 className={`text-xs font-semibold ${tone}`}>{title} ({claims.length})</h4>
      {claims.length ? (
        <ul className="mt-2 space-y-2">
          {claims.slice(0, 8).map((claim, index) => (
            <li key={`${claim.id}-${index}`} className="rounded border border-hairline bg-bg p-2">
              <p className="whitespace-pre-wrap text-xs leading-5 text-ink">{claim.text}</p>
              <p className="mt-1 text-[11px] text-muted">
                {claim.section ? `${claim.section} · ` : ""}{evidenceLinks ? claimStatus(claim, evidenceLinks) : "Prior release"}
              </p>
            </li>
          ))}
          {claims.length > 8 && <li className="text-xs text-muted">And {claims.length - 8} more statements.</li>}
        </ul>
      ) : <p className="mt-2 text-xs text-muted">{emptyText}</p>}
    </section>
  );
}

export function ReleaseComparison({ versions }) {
  if (!Array.isArray(versions) || versions.length < 2) return null;
  const [currentVersion, listedPreviousVersion] = versions;
  const previousVersion = currentVersion.releaseArtifacts?.previous ?? listedPreviousVersion;
  if (currentVersion.documentsUnavailable || previousVersion.documentsUnavailable) {
    return (
      <section className="mt-4 rounded-md border border-hairline bg-bg p-3" aria-label="Release comparison">
        <h3 className="text-xs font-semibold text-ink">Release comparison</h3>
        <p className="mt-2 text-xs leading-5 text-muted">Comparison is unavailable while one of the two latest releases is still loading.</p>
      </section>
    );
  }

  const currentDocument = currentVersion.documents?.[0];
  const previousDocument = previousVersion.documents?.[0];
  if (!currentDocument || !previousDocument) {
    return (
      <section className="mt-4 rounded-md border border-hairline bg-bg p-3" aria-label="Release comparison">
        <h3 className="text-xs font-semibold text-ink">Release comparison</h3>
        <p className="mt-2 text-xs leading-5 text-muted">Add an Annex XI draft to both the latest release and the preceding release to compare their claims.</p>
      </section>
    );
  }

  const { previousClaims, currentClaims, added, removed } = compareClaims(previousDocument, currentDocument);
  const previousCoverage = summarizeEvidenceCoverage(previousDocument.content, previousDocument.claims ?? [], previousDocument.evidence ?? []);
  const currentCoverage = summarizeEvidenceCoverage(currentDocument.content, currentDocument.claims ?? [], currentDocument.evidence ?? []);
  const releaseDiff = buildReleaseDiff(previousVersion, currentVersion);
  const previousReadiness = summarizeObligationReadiness(previousVersion.obligations ?? []);
  const currentReadiness = summarizeObligationReadiness(currentVersion.obligations ?? []);

  return (
    <details className="mt-4 rounded-md border border-hairline bg-bg p-3" aria-label="Release comparison">
      <summary className="cursor-pointer text-xs font-semibold text-ink">
        Compare releases · {previousVersion.versionLabel} → {currentVersion.versionLabel}
      </summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded border border-hairline bg-surface p-3">
          <p className="text-xs font-semibold text-ink">{previousVersion.versionLabel} · draft v{previousDocument.versionNumber}</p>
          <p className="mt-1 text-xs leading-5 text-muted">{previousClaims.length} candidate claims · {previousCoverage.reviewed} with reviewed evidence · {previousCoverage.needsEvidence + previousCoverage.notReviewed + previousCoverage.conflicting} with open evidence review</p>
          <p className="mt-1 text-xs leading-5 text-muted">Obligations: {previousReadiness.statusCounts.approved} approved · {previousReadiness.openBlockers.length} open blockers</p>
        </div>
        <div className="rounded border border-hairline bg-surface p-3">
          <p className="text-xs font-semibold text-ink">{currentVersion.versionLabel} · draft v{currentDocument.versionNumber}</p>
          <p className="mt-1 text-xs leading-5 text-muted">{currentClaims.length} candidate claims · {currentCoverage.reviewed} with reviewed evidence · {currentCoverage.needsEvidence + currentCoverage.notReviewed + currentCoverage.conflicting} with open evidence review</p>
          <p className="mt-1 text-xs leading-5 text-muted">Obligations: {currentReadiness.statusCounts.approved} approved · {currentReadiness.openBlockers.length} open blockers</p>
        </div>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <section>
          <h4 className="text-xs font-semibold text-ink">Obligation status changes ({releaseDiff?.obligationStatusChanges.length ?? 0})</h4>
          {releaseDiff?.obligationStatusChanges.length ? <ul className="mt-2 space-y-1 text-xs text-muted">
            {releaseDiff.obligationStatusChanges.map((change) => <li key={change.key}><span className="font-medium text-ink">{change.key}</span>: {change.from ?? "not present"} → {change.to ?? "not present"}</li>)}
          </ul> : <p className="mt-2 text-xs text-muted">No obligation status changes.</p>}
        </section>
        <section>
          <h4 className="text-xs font-semibold text-ink">Evidence file changes ({(releaseDiff?.evidenceFilesAdded.length ?? 0) + (releaseDiff?.evidenceFilesRemoved.length ?? 0)})</h4>
          {[...(releaseDiff?.evidenceFilesAdded ?? []).map((file) => ({ ...file, change: "Added" })), ...(releaseDiff?.evidenceFilesRemoved ?? []).map((file) => ({ ...file, change: "Removed" }))].length ? (
            <ul className="mt-2 space-y-1 text-xs text-muted">
              {[...(releaseDiff?.evidenceFilesAdded ?? []).map((file) => ({ ...file, change: "Added" })), ...(releaseDiff?.evidenceFilesRemoved ?? []).map((file) => ({ ...file, change: "Removed" }))].map((file) => <li key={`${file.change}-${file.fileId}`}>{file.change}: {file.fileName} · SHA-256 {file.sha256.slice(0, 12)}…</li>)}
            </ul>
          ) : <p className="mt-2 text-xs text-muted">No evidence file attachment changes.</p>}
        </section>
        <section className="sm:col-span-2">
          <h4 className="text-xs font-semibold text-ink">Reviewer sign-off changes ({releaseDiff?.signoffsAdded.length ?? 0} added · {releaseDiff?.signoffsRemoved.length ?? 0} removed)</h4>
          {[...(releaseDiff?.signoffsAdded ?? []).map((item) => ({ ...item, change: "Added" })), ...(releaseDiff?.signoffsRemoved ?? []).map((item) => ({ ...item, change: "Removed" }))].map((item, index) => <p key={`${item.change}-${item.roleKey}-${item.actorSubject}-${index}`} className="mt-1 text-xs text-muted">{item.change}: {item.roleKey} · {item.actorSubject} · {item.signedAt ? new Date(item.signedAt).toLocaleString() : "time unavailable"}</p>)}
          {!releaseDiff?.signoffsAdded.length && !releaseDiff?.signoffsRemoved.length && <p className="mt-1 text-xs text-muted">No sign-off changes.</p>}
        </section>
      </div>
      <p className="mt-3 rounded border border-hairline bg-surface p-2 text-xs leading-5 text-muted">
        Approval rationale: {releaseDiff?.approvalRationale.previous ?? "No prior approval rationale"} → {releaseDiff?.approvalRationale.current ?? "No current approval rationale"}{releaseDiff?.approvalRationale.changed ? " · changed" : " · unchanged"}
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <ClaimChanges title="Added in latest draft" claims={added} evidenceLinks={currentDocument.evidence ?? []} emptyText="No unmatched statements were added." tone="text-accent" />
        <ClaimChanges title="No exact text match in latest draft" claims={removed} evidenceLinks={null} emptyText="All prior statements also appear in the latest draft." tone="text-ink" />
      </div>
      <p className="mt-4 border-t border-hairline pt-3 text-[11px] leading-5 text-dim">
        This comparison matches candidate text exactly after whitespace and case normalization. Reworded claims appear as a removal and an addition. It does not assess correctness, legal relevance, or compliance; candidate extraction can miss statements.
      </p>
    </details>
  );
}
