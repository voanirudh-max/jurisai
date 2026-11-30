function boundedText(value, limit = 500) {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

function readSourceAnchor(source, markdown) {
  if (!source || typeof source !== "object" || typeof markdown !== "string") return null;
  const { startLine, endLine, startOffset, endOffset } = source;
  if (![startLine, endLine, startOffset, endOffset].every(Number.isSafeInteger) ||
      startLine < 1 || endLine < startLine || startOffset < 0 || endOffset <= startOffset || endOffset > markdown.length) return null;
  return { startLine, endLine, startOffset, endOffset };
}

function formatDraftContext(markdown, source) {
  const lines = markdown.split(/\r?\n/);
  const firstLine = Math.max(1, source.startLine - 1);
  const visibleLines = lines.slice(firstLine - 1, Math.min(lines.length, source.endLine + 1));
  return visibleLines.map((line, index) => {
    const lineNumber = firstLine + index;
    const isSource = lineNumber >= source.startLine && lineNumber <= source.endLine;
    return `${isSource ? "› " : "  "}${lineNumber}: ${line}`;
  }).join("\n");
}

export function readEvidenceMap(content, storedClaims = []) {
  const stored = Array.isArray(storedClaims)
    ? storedClaims.slice(0, 100).flatMap((claim) => {
      const text = boundedText(claim?.claimText, 2000);
      const id = typeof claim?.claimId === "string" && /^[A-Za-z0-9._:-]{1,120}$/.test(claim.claimId.trim()) ? claim.claimId.trim() : "";
      if (!text || !id) return [];
      return [{
        id,
        text,
        section: boundedText(claim.section, 160),
        ruleCitation: boundedText(claim.ruleCitation, 180),
        ruleVersion: boundedText(claim.ruleVersion, 80),
        origin: claim.origin === "draft_candidate" ? "draft_candidate" : "manual",
        conflict: false,
        persisted: true,
        evidence: [],
      }];
    })
    : [];
  const map = content?.evidenceMap;
  if (!map || typeof map !== "object" || !Array.isArray(map.claims)) return stored;
  const embedded = map.claims.slice(0, 100).flatMap((claim, index) => {
    if (!claim || typeof claim !== "object") return [];
    const text = boundedText(claim.text, 1000);
    if (!text) return [];
    const evidence = Array.isArray(claim.evidence)
      ? claim.evidence.slice(0, 20).flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const name = boundedText(item.sourceName, 160);
          if (!name) return [];
          return [{
            sourceName: name,
            location: boundedText(item.location, 240),
            reviewStatus: item.reviewStatus === "reviewed" ? "reviewed" : "unreviewed",
          }];
        })
      : [];
    return [{
      id: typeof claim.id === "string" && /^[A-Za-z0-9._:-]{1,120}$/.test(claim.id.trim()) ? claim.id.trim() : `claim-${index + 1}`,
      text,
      section: boundedText(claim.section, 160),
      ruleCitation: boundedText(claim.rule?.citation, 180),
      ruleVersion: boundedText(claim.rule?.version, 80),
      origin: claim.origin === "draft_candidate" ? "draft_candidate" : "manual",
      conflict: claim.conflict === true,
      source: readSourceAnchor(claim.source, content?.markdown),
      persisted: false,
      evidence,
    }];
  });
  const embeddedById = new Map(embedded.map((claim) => [claim.id, claim]));
  const storedIds = new Set(stored.map((claim) => claim.id));
  const mergedStored = stored.map((claim) => ({
    ...claim,
    source: embeddedById.get(claim.id)?.source ?? null,
  }));
  return [...mergedStored, ...embedded.filter((claim) => !storedIds.has(claim.id))].slice(0, 100);
}

export function EvidenceCoverage({ content, storedClaims = [], evidenceLinks = [], availableEvidence = [], attachAction, linkEvidenceAction, createClaimAction, reviewAction, uploadFileAction, deleteFileAction, canAttach = false, canReview = false, documentId, organizationId, modelId, modelVersionId }) {
  const claims = readEvidenceMap(content, storedClaims);
  const summary = summarizeEvidenceCoverage(content, storedClaims, evidenceLinks);

  return (
    <section className="mt-3 rounded-md border border-hairline bg-bg p-3" aria-label="Evidence coverage">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold text-ink">Claim evidence</h3>
        {claims?.length > 0 && <p className="text-xs text-muted">{summary.reviewed} of {claims.length} claims have reviewed evidence · {summary.fileBacked} claims link to files</p>}
      </div>
      {claims.length > 0 && (
        <p className="mt-2 text-xs leading-5 text-muted">
          Evidence status: {summary.needsEvidence} need evidence · {summary.notReviewed} have evidence awaiting review · {summary.conflicting} have conflicting evidence.
        </p>
      )}
      {content?.evidenceMap?.extraction === "markdown_paragraph_candidates" && (
        <p className="mt-2 text-xs leading-5 text-muted">These are paragraph and list excerpts from generated Markdown. They are candidate statements only: extraction may miss claims and does not check accuracy or legal relevance.</p>
      )}
      {availableEvidence.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs font-medium text-ink">Model-version evidence ({availableEvidence.length})</summary>
          <ul className="mt-2 space-y-2 text-xs text-muted">
            {availableEvidence.map((item) => (
              <li key={item.id} className="rounded bg-surface p-2">
                <p>{item.sourceName} · {item.sourceLocation} · {item.reviewStatus}</p>
                <EvidenceFileList item={item} uploadFileAction={uploadFileAction} deleteFileAction={deleteFileAction} organizationId={organizationId} modelId={modelId} modelVersionId={modelVersionId} />
                {item.sourceValue && <details className="mt-1">
                  <summary className="cursor-pointer text-ink">View supplied answer</summary>
                  <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-xs">{item.sourceValue}</pre>
                  <p className="mt-1 text-[11px] text-dim">This is the answer supplied in the generation form. It has not been independently verified.</p>
                </details>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {canAttach && createClaimAction && (
        <details className="mt-3">
          <summary className="cursor-pointer font-medium text-ink">Add a claim to review</summary>
          <form action={createClaimAction} className="mt-2 grid gap-2">
            <label className="text-xs text-muted">Claim ID
              <input name="claimId" required maxLength={120} className="mt-1 w-full rounded border border-hairline bg-bg px-2 py-1.5 text-xs text-ink" placeholder="e.g. section-1-model-description" />
            </label>
            <label className="text-xs text-muted">Claim text from the draft
              <textarea name="claimText" required maxLength={2000} rows={3} className="mt-1 w-full rounded border border-hairline bg-bg px-2 py-1.5 text-xs text-ink" />
            </label>
            <label className="text-xs text-muted">Draft section
              <input name="section" required maxLength={160} className="mt-1 w-full rounded border border-hairline bg-bg px-2 py-1.5 text-xs text-ink" placeholder="e.g. 1. Model description" />
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-xs text-muted">Rule citation (optional)
                <input name="ruleCitation" maxLength={180} className="mt-1 w-full rounded border border-hairline bg-bg px-2 py-1.5 text-xs text-ink" />
              </label>
              <label className="text-xs text-muted">Rule/template version (optional)
                <input name="ruleVersion" maxLength={80} className="mt-1 w-full rounded border border-hairline bg-bg px-2 py-1.5 text-xs text-ink" />
              </label>
            </div>
            <p className="text-xs text-dim">Copy only the claim and rule reference needed for review. Do not add confidential source content.</p>
            <button className="w-fit rounded border border-hairline px-3 py-1.5 text-xs font-medium text-ink">Add claim</button>
          </form>
        </details>
      )}
      {!claims?.length ? (
        <p className="mt-2 text-xs leading-5 text-muted">
          No claim-to-source links are recorded for this draft. Treat its statements as unverified until a reviewer checks them against source material.
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {claims.map((claim) => {
            const status = claim.conflict
              ? "Conflicting evidence"
              : evidenceLinks.some((item) => item.claimId === claim.id && item.reviewStatus === "conflicting")
                ? "Conflicting evidence"
                : !claim.evidence.length && !evidenceLinks.some((item) => item.claimId === claim.id)
                ? claim.origin === "draft_candidate" ? "Needs evidence" : "Evidence missing"
                : claim.evidence.some((item) => item.reviewStatus !== "reviewed") || evidenceLinks.some((item) => item.claimId === claim.id && item.reviewStatus === "unreviewed")
                  ? "Evidence not reviewed"
                  : "Evidence reviewed";
            const linkedEvidence = evidenceLinks.filter((item) => item.claimId === claim.id);
            const unlinkedEvidence = availableEvidence.filter((item) => !linkedEvidence.some((linked) => linked.evidenceId === item.id));
            return (
              <li id={`claim-${documentId ? `${documentId}-` : ""}${encodeURIComponent(claim.id)}`} key={claim.id} className="rounded border border-hairline bg-surface p-3 scroll-mt-6">
                <div className="flex flex-wrap justify-between gap-2">
                  {claim.section && <span className="text-xs text-muted">{claim.section}</span>}
                  <span className="text-xs font-medium text-ink">{status}</span>
                </div>
                <p className="mt-1 text-xs leading-5 text-ink">{claim.text}</p>
                {claim.origin === "draft_candidate" && <p className="mt-2 text-xs text-dim">Candidate excerpt from generated text · check its accuracy and attach evidence.</p>}
                {claim.source && typeof content?.markdown === "string" && (
                  <details className="mt-2 rounded bg-bg p-2">
                    <summary className="cursor-pointer text-xs font-medium text-ink">View draft source · lines {claim.source.startLine}{claim.source.endLine !== claim.source.startLine ? `–${claim.source.endLine}` : ""}</summary>
                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-xs leading-5 text-muted">{formatDraftContext(content.markdown, claim.source)}</pre>
                    <p className="mt-1 text-[11px] text-dim">The marked lines are the exact Markdown span used for this candidate. Line and character positions are draft-relative; this points back to generated text, not to evidence or verification.</p>
                  </details>
                )}
                {(claim.ruleCitation || claim.ruleVersion) && (
                  <p className="mt-2 text-xs text-muted">Rule: {claim.ruleCitation || "Citation missing"}{claim.ruleVersion ? ` · ${claim.ruleVersion}` : ""}</p>
                )}
                {claim.evidence.length > 0 || linkedEvidence.length > 0 ? (
                  <ul className="mt-2 space-y-1 text-xs text-muted">
                    {claim.evidence.map((item, index) => (
                      <li key={`${claim.id}-evidence-${index}`}>
                        Source: {item.sourceName}{item.location ? ` · ${item.location}` : " · location missing"} · {item.reviewStatus}
                      </li>
                    ))}
                    {linkedEvidence.map((item) => (
                      <li key={item.evidenceId} className="rounded bg-bg p-2">
                        <p>Source: {item.sourceName} · {item.sourceLocation} · {item.reviewStatus}</p>
                        <p className="mt-1 text-[11px] text-dim">{item.files?.length ?? 0} attached files</p>
                        {item.sourceValue && <details className="mt-1">
                          <summary className="cursor-pointer text-ink">View supplied answer</summary>
                          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-xs">{item.sourceValue}</pre>
                          <p className="mt-1 text-[11px] text-dim">This answer was supplied in the generation form; the review status applies to this evidence record.</p>
                        </details>}
                        <EvidenceFileList item={item} uploadFileAction={uploadFileAction} deleteFileAction={deleteFileAction} organizationId={organizationId} modelId={modelId} modelVersionId={modelVersionId} />
                        {canReview && reviewAction && (
                          <div className="mt-2 flex flex-col gap-2">
                            {item.reviewStatus !== "reviewed" && <form action={reviewAction.bind(null, item.evidenceId)} className="flex flex-wrap items-end gap-2">
                              <input type="hidden" name="status" value="reviewed" />
                              <label className="min-w-48 flex-1 text-[11px] text-dim">Reviewer note (optional)
                                <textarea name="comment" maxLength={2000} rows={2} className="mt-1 w-full rounded border border-hairline bg-surface px-2 py-1 text-xs text-ink" placeholder="What did you check?" />
                              </label>
                              <button className="rounded border border-hairline px-2 py-1 text-ink">Mark reviewed</button>
                            </form>}
                            {item.reviewStatus !== "conflicting" && <form action={reviewAction.bind(null, item.evidenceId)} className="flex flex-wrap items-end gap-2">
                              <input type="hidden" name="status" value="conflicting" />
                              <label className="min-w-48 flex-1 text-[11px] text-dim">Why is this conflicting? (required)
                                <textarea name="comment" required minLength={1} maxLength={2000} rows={2} className="mt-1 w-full rounded border border-hairline bg-surface px-2 py-1 text-xs text-ink" placeholder="Describe the discrepancy or source issue." />
                              </label>
                              <button className="rounded border border-hairline px-2 py-1 text-ink">Mark conflicting</button>
                            </form>}
                          </div>
                        )}
                        {item.history?.length > 0 && (
                          <details className="mt-2">
                            <summary className="cursor-pointer text-ink">Evidence history ({item.history.length})</summary>
                            <ul className="mt-1 space-y-1">
                              {item.history.map((event) => <li key={event.id}>
                                <span>{event.action.replaceAll("_", " ")} · {new Date(event.occurredAt).toLocaleString()}</span>
                                {event.comment && <p className="mt-0.5 whitespace-pre-wrap text-dim">Rationale: {event.comment}</p>}
                              </li>)}
                            </ul>
                          </details>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : <p className="mt-2 text-xs text-muted">No source attached.</p>}
                {canAttach && attachAction && claim.persisted && (
                  <details className="mt-3">
                    <summary className="cursor-pointer font-medium text-ink">Attach source reference</summary>
                    <form action={attachAction.bind(null, claim.id)} className="mt-2 grid gap-2">
                      <label className="text-xs text-muted">Source name
                        <input name="sourceName" required maxLength={200} className="mt-1 w-full rounded border border-hairline bg-bg px-2 py-1.5 text-xs text-ink" placeholder="e.g. Model card" />
                      </label>
                      <label className="text-xs text-muted">Location
                        <input name="sourceLocation" required maxLength={240} className="mt-1 w-full rounded border border-hairline bg-bg px-2 py-1.5 text-xs text-ink" placeholder="e.g. Section 2, paragraph 3" />
                      </label>
                      <p className="text-xs text-dim">Reference metadata only. Do not paste confidential content or upload files.</p>
                      <button className="w-fit rounded border border-hairline px-3 py-1.5 text-xs font-medium text-ink">Attach reference</button>
                    </form>
                  </details>
                )}
                {canAttach && linkEvidenceAction && claim.persisted && unlinkedEvidence.length > 0 && (
                  <details className="mt-3">
                    <summary className="cursor-pointer font-medium text-ink">Link model-version evidence</summary>
                    <form action={linkEvidenceAction.bind(null, claim.id)} className="mt-2 grid gap-2">
                      <label className="text-xs text-muted">Evidence item
                        <select name="evidenceId" required defaultValue="" className="mt-1 w-full rounded border border-hairline bg-bg px-2 py-1.5 text-xs text-ink">
                          <option value="" disabled>Choose an answer</option>
                          {unlinkedEvidence.map((item) => <option key={item.id} value={item.id}>{item.sourceLocation} · {item.reviewStatus}</option>)}
                        </select>
                      </label>
                      <p className="text-xs text-dim">Linking records a human-selected relationship. It does not establish that the answer supports the claim.</p>
                      <button className="w-fit rounded border border-hairline px-3 py-1.5 text-xs font-medium text-ink">Link evidence</button>
                    </form>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs text-dim">A reviewed source link is a traceability aid, not proof of legal compliance.</p>
    </section>
  );
}

function EvidenceFileList({ item, uploadFileAction, deleteFileAction, organizationId, modelId, modelVersionId }) {
  const files = item.files ?? [];
  const evidenceId = item.evidenceId ?? item.id;
  return (
    <div className="mt-2 space-y-2">
      {files.map((file) => (
        <div key={file.id} className="rounded border border-hairline bg-bg p-2 text-[11px] text-muted">
          <p className="font-medium text-ink">{file.fileName} · {(file.byteSize / 1024).toFixed(1)} KB · {file.mimeType}</p>
          <p className="break-all">SHA-256: {file.sha256}</p>
          {organizationId && modelId && modelVersionId && <a className="mr-3 underline" href={`/workspace/evidence-files/${organizationId}/${modelId}/${modelVersionId}/${evidenceId}/${file.id}`}>Download</a>}
          {deleteFileAction && <form action={deleteFileAction.bind(null, evidenceId, file.id)} className="inline"><button className="underline">Remove</button></form>}
        </div>
      ))}
      {uploadFileAction && <form action={uploadFileAction.bind(null, evidenceId)} className="flex flex-wrap items-center gap-2">
        <input type="file" name="file" required accept=".pdf,.txt,.csv,.png,.jpg,.jpeg,.docx" className="max-w-full text-[11px] text-muted" />
        <button className="rounded border border-hairline px-2 py-1 text-[11px] text-ink">Attach file</button>
        <span className="text-[10px] text-dim">Max 10 MB. Private local storage.</span>
      </form>}
    </div>
  );
}

export function summarizeEvidenceCoverage(content, storedClaims = [], evidenceLinks = []) {
  const claims = readEvidenceMap(content, storedClaims);
  const summary = { total: claims.length, reviewed: 0, needsEvidence: 0, notReviewed: 0, conflicting: 0, fileBacked: 0 };
  for (const claim of claims) {
    const linked = evidenceLinks.filter((item) => item.claimId === claim.id);
    if (linked.some((item) => item.files?.length > 0)) summary.fileBacked += 1;
    const statuses = [...claim.evidence.map((item) => item.reviewStatus), ...linked.map((item) => item.reviewStatus)];
    const hasConflict = claim.conflict || linked.some((item) => item.reviewStatus === "conflicting");
    if (hasConflict) summary.conflicting += 1;
    else if (statuses.length === 0) summary.needsEvidence += 1;
    else if (statuses.every((status) => status === "reviewed")) summary.reviewed += 1;
    else summary.notReviewed += 1;
  }
  return summary;
}
