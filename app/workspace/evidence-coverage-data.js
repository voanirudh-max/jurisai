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

export function formatDraftContext(markdown, source) {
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
          return [{ sourceName: name, location: boundedText(item.location, 240), reviewStatus: item.reviewStatus === "reviewed" ? "reviewed" : "unreviewed" }];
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
  const mergedStored = stored.map((claim) => ({ ...claim, source: embeddedById.get(claim.id)?.source ?? null }));
  return [...mergedStored, ...embedded.filter((claim) => !storedIds.has(claim.id))].slice(0, 100);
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
