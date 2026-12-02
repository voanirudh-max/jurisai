import { readEvidenceMap, summarizeEvidenceCoverage } from "./evidence-coverage-data.js";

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

const OBLIGATION_STATUSES = ["missing", "in_progress", "ready_for_review", "approved"];

function isoDate(value) {
  return value ? new Date(value).toISOString() : null;
}

function fileManifest(version) {
  const obligations = version?.obligations ?? [];
  const files = new Map();
  for (const document of version?.documents ?? []) {
    for (const link of document.evidence ?? []) {
      for (const file of link.files ?? []) {
        const existing = files.get(file.id) ?? {
          fileId: file.id,
          evidenceId: link.evidenceId,
          sourceName: link.sourceName ?? null,
          fileName: file.fileName,
          mimeType: file.mimeType,
          byteSize: file.byteSize,
          sha256: file.sha256,
          uploadedBy: file.uploadedBySubject,
          uploadedAt: isoDate(file.uploadedAt),
          linkedClaimIds: [],
          linkedObligationKeys: [],
        };
        if (!existing.linkedClaimIds.includes(link.claimId)) existing.linkedClaimIds.push(link.claimId);
        for (const obligation of obligations) {
          if ((obligation.claims ?? []).some((claim) => claim.claimId === link.claimId)
            && !existing.linkedObligationKeys.includes(obligation.key)) {
            existing.linkedObligationKeys.push(obligation.key);
          }
        }
        files.set(file.id, existing);
      }
    }
  }
  for (const evidence of version?.documents?.[0]?.availableEvidence ?? []) {
    for (const file of evidence.files ?? []) {
      if (!files.has(file.id)) files.set(file.id, {
        fileId: file.id,
        evidenceId: evidence.id,
        sourceName: evidence.sourceName ?? null,
        fileName: file.fileName,
        mimeType: file.mimeType,
        byteSize: file.byteSize,
        sha256: file.sha256,
        uploadedBy: file.uploadedBySubject,
        uploadedAt: isoDate(file.uploadedAt),
        linkedClaimIds: [],
        linkedObligationKeys: [],
      });
    }
  }
  return [...files.values()].sort((left, right) => left.fileName.localeCompare(right.fileName));
}

export function summarizeObligationReadiness(obligations = []) {
  const statusCounts = Object.fromEntries(OBLIGATION_STATUSES.map((status) => [status, 0]));
  const items = obligations.map((item) => {
    if (statusCounts[item.status] !== undefined) statusCounts[item.status] += 1;
    const blockers = Array.isArray(item.blockers) ? item.blockers : [];
    return {
      key: item.key,
      title: item.title,
      section: item.section,
      status: item.status,
      assignee: item.assigneeSubject ?? item.assignee ?? null,
      claimCount: item.claimCount ?? item.claims?.length ?? 0,
      evidenceCount: item.evidenceCount ?? 0,
      evidenceFileCount: item.evidenceFileCount ?? 0,
      blockers,
    };
  });
  return {
    total: items.length,
    statusCounts,
    sections: items.map(({ key, title, section, status }) => ({ key, title, section, status })),
    items,
    openBlockers: items.flatMap((item) => item.blockers.map((blocker) => ({ obligationKey: item.key, blocker }))),
  };
}

function latestApproval(version) {
  const document = version?.documents?.[0];
  return (document?.audit ?? []).find((event) => event.action === "approve") ?? null;
}

export function buildReleaseDiff(previous, current) {
  if (!previous || !current) return null;
  const previousObligations = new Map((previous.obligations ?? []).map((item) => [item.key, item]));
  const currentObligations = new Map((current.obligations ?? []).map((item) => [item.key, item]));
  const obligationStatusChanges = [...new Set([...previousObligations.keys(), ...currentObligations.keys()])]
    .map((key) => ({ key, from: previousObligations.get(key)?.status ?? null, to: currentObligations.get(key)?.status ?? null }))
    .filter((change) => change.from !== change.to);
  const previousFiles = fileManifest(previous);
  const currentFiles = fileManifest(current);
  const fingerprint = (file) => `${file.fileName}\u0000${file.sha256}`;
  const previousFileKeys = new Set(previousFiles.map(fingerprint));
  const currentFileKeys = new Set(currentFiles.map(fingerprint));
  const approvalBefore = latestApproval(previous);
  const approvalAfter = latestApproval(current);
  const collaborationBefore = previous?.documents?.[0]?.collaboration;
  const collaborationAfter = current?.documents?.[0]?.collaboration;
  const signoffFingerprint = (item) => `${item.roleKey}\u0000${item.actorSubject}\u0000${item.rationale}`;
  const previousSignoffs = collaborationBefore?.signoffHistory ?? [];
  const currentSignoffs = collaborationAfter?.signoffHistory ?? [];
  const currentSignoffKeys = new Set(currentSignoffs.map(signoffFingerprint));
  const previousSignoffKeys = new Set(previousSignoffs.map(signoffFingerprint));
  return {
    fromVersion: previous.versionLabel,
    toVersion: current.versionLabel,
    obligationStatusChanges,
    evidenceFilesAdded: currentFiles.filter((file) => !previousFileKeys.has(fingerprint(file))),
    evidenceFilesRemoved: previousFiles.filter((file) => !currentFileKeys.has(fingerprint(file))),
    approvalRationale: {
      previous: approvalBefore?.comment ?? null,
      current: approvalAfter?.comment ?? null,
      previousApprovedAt: isoDate(approvalBefore?.occurredAt),
      currentApprovedAt: isoDate(approvalAfter?.occurredAt),
      changed: (approvalBefore?.comment ?? null) !== (approvalAfter?.comment ?? null),
    },
    signoffsAdded: currentSignoffs.filter((item) => !previousSignoffKeys.has(signoffFingerprint(item))),
    signoffsRemoved: previousSignoffs.filter((item) => !currentSignoffKeys.has(signoffFingerprint(item))),
  };
}

export function buildReviewPackageData({ workspaceName, model, version, document, obligations = version?.obligations ?? [], previousRelease = null }) {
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
  const releaseVersion = { ...version, documents: [{ ...document, availableEvidence: document.availableEvidence ?? [] }], obligations };
  const obligationReadiness = summarizeObligationReadiness(obligations);
  return {
    schemaVersion: 1,
    packageType: `jurisai_${document.documentType ?? "annex_xi"}_review_package`,
    workspace: { name: workspaceName },
    model: {
      name: model.name,
      providerName: model.providerName || null,
      versionLabel: version.versionLabel,
      releaseDate: version.releaseDate ? new Date(version.releaseDate).toISOString().slice(0, 10) : null,
    },
    document: {
      type: document.documentType ?? "annex_xi",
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
    obligationReadiness,
    evidenceFileManifest: fileManifest(releaseVersion),
    releaseDiff: buildReleaseDiff(previousRelease, releaseVersion),
    claims: claimsForExport,
    unlinkedVersionEvidence: unlinkedEvidence,
    reviewHistory: (document.audit ?? []).map((event) => ({
      action: event.action,
      fromStatus: event.fromStatus ?? null,
      toStatus: event.toStatus ?? null,
      comment: event.comment ?? null,
      occurredAt: event.occurredAt ? new Date(event.occurredAt).toISOString() : null,
    })),
    reviewCollaboration: {
      tasks: (document.collaboration?.tasks ?? []).map(({ id, targetType, targetId, assigneeSubject, dueOn, status, createdAt, updatedAt }) => ({ id, targetType, targetId, assigneeSubject, dueOn, status, createdAt: isoDate(createdAt), updatedAt: isoDate(updatedAt) })),
      comments: (document.collaboration?.comments ?? []).map(({ id, targetType, targetId, parentCommentId, body, blocking, resolutionStatus, createdBySubject, createdAt, resolvedBySubject, resolvedAt }) => ({ id, targetType, targetId, parentCommentId, body, blocking, resolutionStatus, createdBySubject, createdAt: isoDate(createdAt), resolvedBySubject, resolvedAt: isoDate(resolvedAt) })),
      requirements: (document.collaboration?.requirements ?? []).filter((item) => item.requiredCount > 0).map((item) => ({ roleKey: item.roleKey, requiredCount: item.requiredCount, signoffs: item.signoffs.map(({ actorSubject, rationale, signedAt }) => ({ actorSubject, rationale, signedAt: isoDate(signedAt) })) })),
      signoffHistory: (document.collaboration?.signoffHistory ?? []).map(({ roleKey, actorSubject, rationale, signedAt }) => ({ roleKey, actorSubject, rationale, signedAt: isoDate(signedAt) })),
    },
    exportNotice: "This package is a workspace snapshot. Claim extraction may omit statements. Evidence links and review labels record workflow activity; they do not establish factual accuracy, legal relevance, or compliance. Raw generation answers are intentionally excluded.",
  };
}
