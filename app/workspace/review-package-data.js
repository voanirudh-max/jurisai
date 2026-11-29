import { readEvidenceMap, summarizeEvidenceCoverage } from "./evidence-coverage";

function claimEvidenceStatus(claim, linkedEvidence) {
  if (claim.conflict || linkedEvidence.some((item) => item.reviewStatus === "conflicting")) {
    return "conflicting";
  }
  const statuses = [
    ...claim.evidence.map((item) => item.reviewStatus),
    ...linkedEvidence.map((item) => item.reviewStatus),
  ];
  if (!statuses.length) return claim.origin === "draft_candidate" ? "needs_evidence" : "evidence_missing";
  if (statuses.every((status) => status === "reviewed")) return "reviewed";
  return "not_reviewed";
}

function evidenceReference(item) {
  return {
    sourceName: item.sourceName,
    location: item.sourceLocation ?? item.location ?? "",
    sourceType: item.sourceType ?? "claim_reference",
    reviewStatus: item.reviewStatus === "reviewed" ? "reviewed" : item.reviewStatus === "conflicting" ? "conflicting" : "unreviewed",
    reviewedAt: item.reviewedAt ? new Date(item.reviewedAt).toISOString() : null,
    history: Array.isArray(item.history) ? item.history.map((event) => ({
      action: event.action,
      comment: event.comment ?? null,
      occurredAt: event.occurredAt ? new Date(event.occurredAt).toISOString() : null,
    })) : [],
  };
}

export function buildReviewPackageData({ workspaceName, model, version, document }) {
  const claims = readEvidenceMap(document.content, document.claims ?? []);
  const evidenceLinks = document.evidence ?? [];
  const linksByClaim = new Map();
  for (const link of evidenceLinks) {
    const linked = linksByClaim.get(link.claimId) ?? [];
    linked.push(evidenceReference(link));
    linksByClaim.set(link.claimId, linked);
  }
  const claimsForExport = claims.map((claim) => {
    const linkedEvidence = linksByClaim.get(claim.id) ?? [];
    return {
      claimId: claim.id,
      text: claim.text,
      section: claim.section || "Unspecified section",
      origin: claim.origin,
      evidenceStatus: claimEvidenceStatus(claim, linkedEvidence),
      draftSource: claim.source ? { startLine: claim.source.startLine, endLine: claim.source.endLine } : null,
      embeddedEvidence: claim.evidence.map((item) => ({
        sourceName: item.sourceName,
        location: item.location,
        reviewStatus: item.reviewStatus,
      })),
      linkedEvidence,
    };
  });
  const linkedEvidenceIds = new Set(evidenceLinks.map((item) => item.evidenceId));
  const unlinkedEvidence = (document.availableEvidence ?? [])
    .filter((item) => !linkedEvidenceIds.has(item.id))
    .map((item) => ({
      sourceName: item.sourceName,
      location: item.sourceLocation,
      sourceType: item.sourceType,
      reviewStatus: item.reviewStatus,
      createdAt: item.createdAt ? new Date(item.createdAt).toISOString() : null,
    }));

  const metadata = document.generationMetadata ?? {};
  const summary = summarizeEvidenceCoverage(document.content, document.claims ?? [], evidenceLinks);
  return {
    schemaVersion: 1,
    packageType: "jurisai_annex_xi_review_package",
    workspace: { name: workspaceName },
    model: {
      name: model.name,
      providerName: model.providerName || null,
      versionLabel: version.versionLabel,
      releaseDate: version.releaseDate ? new Date(version.releaseDate).toISOString().slice(0, 10) : null,
    },
    document: {
      type: "annex_xi",
      versionNumber: document.versionNumber,
      status: document.status,
      createdAt: document.createdAt ? new Date(document.createdAt).toISOString() : null,
      generatedWith: {
        provider: typeof metadata.provider === "string" ? metadata.provider : null,
        providerModel: typeof metadata.providerModel === "string" ? metadata.providerModel : null,
        promptVersion: typeof metadata.promptVersion === "string" ? metadata.promptVersion : null,
        generatedAt: typeof metadata.generatedAt === "string" ? metadata.generatedAt : null,
      },
      markdown: typeof document.content?.markdown === "string" ? document.content.markdown : "",
    },
    evidenceSummary: summary,
    claims: claimsForExport,
    unlinkedVersionEvidence: unlinkedEvidence,
    reviewHistory: (document.audit ?? []).map((event) => ({
      action: event.action,
      fromStatus: event.fromStatus ?? null,
      toStatus: event.toStatus ?? null,
      comment: event.comment ?? null,
      occurredAt: event.occurredAt ? new Date(event.occurredAt).toISOString() : null,
    })),
    exportNotice: "This package is a workspace snapshot. Claim extraction may omit statements. Evidence links and review labels record workflow activity; they do not establish factual accuracy, legal relevance, or compliance. Raw generation answers are intentionally excluded.",
  };
}
