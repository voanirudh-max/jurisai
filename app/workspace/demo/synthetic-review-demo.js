"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ReviewPackageDownload } from "../review-package-download";
import { buildReviewPackageData } from "../review-package-data";
import { DemoWalkthrough } from "../demo-walkthrough";

const INITIAL_CLAIMS = [
  {
    id: "architecture",
    section: "2. Model architecture",
    text: "The model uses a decoder-only transformer architecture with 48 layers.",
    sourceAnchor: "Synthetic Annex XI draft · section 2, paragraph 1",
    evidenceIds: [],
  },
  {
    id: "training-data",
    section: "3. Training data",
    text: "Pre-training used a mixture of licensed, public-domain, and web-crawled text.",
    sourceAnchor: "Synthetic Annex XI draft · section 3, paragraph 2",
    evidenceIds: [],
  },
  {
    id: "compute",
    section: "5. Training process",
    text: "The final pre-training run used 2,400 NVIDIA H100 GPUs for 21 days.",
    sourceAnchor: "Synthetic Annex XI draft · section 5, paragraph 1",
    evidenceIds: [],
  },
];

const INITIAL_OBLIGATIONS = [
  { key: "model_overview", section: "Annex XI Section 1 point 1", title: "General model description", status: "in_progress", assignee: "Model team", claimIds: [] },
  { key: "architecture_design", section: "Annex XI Section 1 point 2(b)", title: "Architecture and design specifications", status: "in_progress", assignee: "Model team", claimIds: ["architecture"] },
  { key: "training_validation_data", section: "Annex XI Section 1 point 2(c)", title: "Training, testing, and validation data", status: "missing", assignee: "", claimIds: ["training-data"] },
  { key: "evaluation_testing", section: "Annex XI Section 2 point 1 · systemic risk", title: "Evaluation and testing", status: "missing", assignee: "", claimIds: [] },
  { key: "risk_management", section: "Annex XI Section 2 point 1 · Article 55(1)(a)", title: "Risk and limitation management", status: "missing", assignee: "", claimIds: [] },
  { key: "cybersecurity", section: "Article 55(1)(d) · systemic risk", title: "Cybersecurity measures", status: "missing", assignee: "", claimIds: [] },
  { key: "compute_training", section: "Annex XI Section 1 point 2(d)", title: "Training computation", status: "in_progress", assignee: "Model team", claimIds: ["compute"] },
  { key: "energy_consumption", section: "Annex XI Section 1 point 2(e)", title: "Training energy consumption", status: "missing", assignee: "", claimIds: [] },
];
const OBLIGATION_STATUSES = ["missing", "in_progress", "ready_for_review", "approved"];
const OBLIGATION_TRANSITIONS = { missing: ["in_progress"], in_progress: ["missing", "ready_for_review"], ready_for_review: ["in_progress", "approved"], approved: ["in_progress"] };

const INITIAL_EVIDENCE = [
  {
    id: "model-card",
    name: "Example model card",
    location: "Section 2 · Architecture",
    excerpt: "Synthetic example: Decoder-only transformer; 48 layers; hidden size 6,144.",
    reviewStatus: "unreviewed",
    rationale: "",
    claimId: null,
  },
  {
    id: "data-register",
    name: "Example data-source register",
    location: "Rows 1–3 · Source categories",
    excerpt: "Synthetic example: licensed book corpus, public-domain archive, filtered web crawl.",
    reviewStatus: "unreviewed",
    rationale: "",
    claimId: null,
  },
  {
    id: "training-log",
    name: "Example training run summary",
    location: "Run 2026-04 · Compute allocation",
    excerpt: "Synthetic example: 2,400 H100 GPUs allocated for a 21-day pre-training run.",
    reviewStatus: "unreviewed",
    rationale: "",
    claimId: null,
  },
];

const INITIAL_AUDIT = [{
  id: "created",
  actor: "Anirudh · Model team",
  action: "Created synthetic Annex XI draft v1",
  time: "Just now",
  comment: "Three extracted statements are marked as candidates and need independent checking.",
}];

const INITIAL_EXTRACTED_FACTS = [
  { id: "fact-architecture", fileId: "model-card", fileName: "Example model card.md", sha256: "a".repeat(64), text: "Architecture: decoder-only transformer with 48 layers and hidden size 6,144.", lineNumber: 12, sourceOffset: 244, endOffset: 320, obligationKey: "architecture_design", confidence: 0.8, reviewStatus: "pending" },
  { id: "fact-data", fileId: "data-register", fileName: "Example data-source register.csv", sha256: "b".repeat(64), text: "Training data includes licensed books, public-domain archives, and filtered web crawl.", lineNumber: 4, sourceOffset: 93, endOffset: 173, obligationKey: "training_validation_data", confidence: 0.95, reviewStatus: "pending" },
  { id: "fact-compute", fileId: "training-log", fileName: "Example training run summary.txt", sha256: "c".repeat(64), text: "The final pre-training run used 2,400 H100 GPUs for 21 days.", lineNumber: 8, sourceOffset: 301, endOffset: 361, obligationKey: "compute_training", confidence: 0.8, reviewStatus: "pending" },
];

const DEMO_PACKS = [
  { id: "gpai-annex-xi", label: "Annex XI", law: "Article 53(1)(a) · Annex XI §1", title: "GPAI Model Dossier", description: "Architecture, training provenance, compute, energy, and an intentional bias-methodology gap.", data: { claims: INITIAL_CLAIMS, evidence: INITIAL_EVIDENCE, facts: INITIAL_EXTRACTED_FACTS, obligations: INITIAL_OBLIGATIONS, gap: "bias_detection_methodology" } },
  { id: "annex-xii-downstream", label: "Annex XII", law: "Article 53(1)(b) · Annex XII", title: "Downstream Deployer Disclosure", description: "Integration specifications, capability boundaries, formats, and IP-safe disclosure limits.", gap: null, data: {
    claims: [{ id: "integration", section: "1. Integration", text: "Synthetic service accepts UTF-8 text up to 32,000 tokens through a versioned HTTPS API.", sourceAnchor: "Synthetic integration specification · section 1", evidenceIds: [] }, { id: "limits", section: "2. Capabilities and limitations", text: "The model generates text summaries and may omit context; human review is required for consequential use.", sourceAnchor: "Synthetic capabilities note · section 2", evidenceIds: [] }],
    evidence: [{ id: "api-spec", name: "Synthetic integration specification", location: "Section 1 · API limits", excerpt: "Versioned HTTPS API; UTF-8 text; maximum 32,000 tokens.", reviewStatus: "unreviewed", rationale: "", claimId: null }, { id: "capability-note", name: "Synthetic capabilities note", location: "Section 2 · Limitations", excerpt: "Text summaries can omit context; human review is needed for consequential use.", reviewStatus: "unreviewed", rationale: "", claimId: null }],
    facts: [{ id: "fact-api", fileId: "api-spec", fileName: "integration-spec.md", sha256: "d".repeat(64), text: "Versioned HTTPS API accepts UTF-8 text up to 32,000 tokens.", lineNumber: 2, sourceOffset: 44, endOffset: 102, obligationKey: "architecture_design", confidence: 0.8, reviewStatus: "pending" }, { id: "fact-limits", fileId: "capability-note", fileName: "capabilities.md", sha256: "e".repeat(64), text: "Text summaries may omit context and require human review for consequential use.", lineNumber: 2, sourceOffset: 38, endOffset: 115, obligationKey: "model_overview", confidence: 0.8, reviewStatus: "pending" }],
    obligations: [{ key: "model_overview", section: "Annex XII §1", title: "General model description", status: "in_progress", assignee: "Provider team", claimIds: ["limits"] }, { key: "architecture_design", section: "Annex XII §1", title: "Integration specifications", status: "in_progress", assignee: "Provider team", claimIds: ["integration"] }, { key: "evaluation_testing", section: "Annex XII §1", title: "Capabilities and limitations", status: "missing", assignee: "", claimIds: ["limits"] }, { key: "risk_management", section: "Article 53(1)(b) · Annex XII", title: "IP-safe disclosure limits", status: "missing", assignee: "", claimIds: [] }],
  } },
  { id: "annex-iv-high-risk", label: "Annex IV", law: "Article 11 · Annex IV", title: "High-Risk SaaS Technical File", description: "Human oversight controls, accuracy evaluation, and post-market monitoring plan.", gap: null, data: {
    claims: [{ id: "oversight", section: "2. Human oversight", text: "Operators can inspect source references and escalate low-confidence outputs for review.", sourceAnchor: "Synthetic oversight note · section 2", evidenceIds: [] }, { id: "accuracy", section: "3. Accuracy evaluation", text: "The synthetic evaluation set achieved 0.91 macro-F1 across its illustrative test split.", sourceAnchor: "Synthetic evaluation report · section 3", evidenceIds: [] }, { id: "monitoring", section: "4. Post-market monitoring", text: "Monthly drift review and incident triage are planned for the fictional service.", sourceAnchor: "Synthetic monitoring plan · section 4", evidenceIds: [] }],
    evidence: [{ id: "oversight-note", name: "Synthetic oversight note", location: "Section 2 · Operator controls", excerpt: "Operators inspect source references and escalate low-confidence outputs.", reviewStatus: "unreviewed", rationale: "", claimId: null }, { id: "evaluation-report", name: "Synthetic evaluation report", location: "Rows 1–3 · Evaluation metrics", excerpt: "Illustrative macro-F1 0.91 on a synthetic holdout set.", reviewStatus: "unreviewed", rationale: "", claimId: null }, { id: "monitoring-plan", name: "Synthetic monitoring plan", location: "Section 4 · Monitoring cadence", excerpt: "Monthly drift review and incident triage are planned.", reviewStatus: "unreviewed", rationale: "", claimId: null }],
    facts: [{ id: "fact-oversight", fileId: "oversight-note", fileName: "oversight.md", sha256: "f".repeat(64), text: "Operators can inspect source references and escalate low-confidence outputs.", lineNumber: 2, sourceOffset: 40, endOffset: 115, obligationKey: "risk_management", confidence: 0.8, reviewStatus: "pending" }, { id: "fact-accuracy", fileId: "evaluation-report", fileName: "evaluation.csv", sha256: "1".repeat(64), text: "Synthetic evaluation macro-F1 is 0.91.", lineNumber: 2, sourceOffset: 14, endOffset: 35, obligationKey: "evaluation_testing", confidence: 0.95, reviewStatus: "pending" }, { id: "fact-monitoring", fileId: "monitoring-plan", fileName: "monitoring.md", sha256: "2".repeat(64), text: "Monthly drift review and incident triage are planned.", lineNumber: 2, sourceOffset: 36, endOffset: 89, obligationKey: "cybersecurity", confidence: 0.8, reviewStatus: "pending" }],
    obligations: [{ key: "model_overview", section: "Annex IV §1", title: "System purpose and design", status: "in_progress", assignee: "System team", claimIds: [] }, { key: "risk_management", section: "Annex IV §2", title: "Human oversight controls", status: "in_progress", assignee: "System team", claimIds: ["oversight"] }, { key: "evaluation_testing", section: "Annex IV §3", title: "Accuracy evaluation", status: "in_progress", assignee: "Evaluation team", claimIds: ["accuracy"] }, { key: "cybersecurity", section: "Article 11 · Annex IV", title: "Post-market monitoring plan", status: "missing", assignee: "", claimIds: ["monitoring"] }],
  } },
];

function evidenceStatusLabel(status) {
  if (status === "reviewed") return "Reviewed";
  if (status === "conflicting") return "Conflict found";
  return "Needs review";
}

function evidenceTone(status) {
  if (status === "reviewed") return "border-[#c8d5cb] bg-accent-tint text-accent";
  if (status === "conflicting") return "border-red-200 bg-red-50 text-red-800";
  return "border-hairline bg-bg text-muted";
}

function claimStatus(claim, evidence) {
  const linked = evidence.filter((item) => claim.evidenceIds.includes(item.id));
  if (linked.some((item) => item.reviewStatus === "conflicting")) return "Conflict found";
  if (!linked.length) return "Needs evidence";
  if (linked.some((item) => item.reviewStatus === "unreviewed")) return "Evidence not reviewed";
  return "Evidence reviewed";
}

function obligationBlockers(obligation, claims, evidence) {
  const linkedClaims = claims.filter((claim) => obligation.claimIds.includes(claim.id));
  const blockers = new Set();
  if (!linkedClaims.length) blockers.add("No linked claims");
  for (const claim of linkedClaims) {
    const linkedEvidence = evidence.filter((item) => claim.evidenceIds.includes(item.id));
    if (!linkedEvidence.length) blockers.add("Claim needs evidence");
    if (linkedEvidence.some((item) => item.reviewStatus === "unreviewed")) blockers.add("Evidence not reviewed");
    if (linkedEvidence.some((item) => item.reviewStatus === "conflicting")) blockers.add("Conflicting evidence");
  }
  return [...blockers];
}

export default function SyntheticReviewDemo() {
  const [selectedPackId, setSelectedPackId] = useState("gpai-annex-xi");
  const [demoPersona, setDemoPersona] = useState("Lead AI Engineer");
  const [claims, setClaims] = useState(INITIAL_CLAIMS);
  const [evidence, setEvidence] = useState(INITIAL_EVIDENCE);
  const [extractedFacts, setExtractedFacts] = useState(INITIAL_EXTRACTED_FACTS);
  const [draftSections, setDraftSections] = useState([]);
  const [obligations, setObligations] = useState(INITIAL_OBLIGATIONS);
  const [obligationStatusFilter, setObligationStatusFilter] = useState("all");
  const [obligationSectionFilter, setObligationSectionFilter] = useState("all");
  const [audit, setAudit] = useState(INITIAL_AUDIT);
  const [documentStatus, setDocumentStatus] = useState("draft");
  const [feedback, setFeedback] = useState("");
  const [approvalRationale, setApprovalRationale] = useState("");
  const [reviewTasks, setReviewTasks] = useState([]);
  const [reviewComments, setReviewComments] = useState([{ id: "bias-gap-comment", targetType: "obligation", targetId: "bias_detection_methodology", body: "Demo gap: add the bias-detection methods, evaluation coverage, and limitations. Attach a source and have a reviewer resolve this thread.", blocking: true, resolved: false }]);
  const [requiredSignoffs, setRequiredSignoffs] = useState(["legal", "technical"]);
  const [signoffs, setSignoffs] = useState([]);
  const [reviewNote, setReviewNote] = useState("");
  const [conflictNotes, setConflictNotes] = useState({});
  const [error, setError] = useState("");
  const selectedPack = DEMO_PACKS.find((item) => item.id === selectedPackId) ?? DEMO_PACKS[0];

  const counts = useMemo(() => {
    const tally = { total: claims.length, needsEvidence: 0, needsReview: 0, conflicts: 0, reviewed: 0, fileBacked: 0 };
    for (const claim of claims) {
      if (evidence.some((item) => claim.evidenceIds.includes(item.id) && item.files?.length)) tally.fileBacked += 1;
      const status = claimStatus(claim, evidence);
      if (status === "Needs evidence") tally.needsEvidence += 1;
      else if (status === "Evidence not reviewed") tally.needsReview += 1;
      else if (status === "Conflict found") tally.conflicts += 1;
      else tally.reviewed += 1;
    }
    return tally;
  }, [claims, evidence]);

  function record(action, comment = "") {
    setAudit((current) => [{
      id: `${Date.now()}-${Math.random()}`,
      actor: demoPersona,
      action,
      time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      comment,
    }, ...current]);
  }

  function linkEvidence(claimId, evidenceId) {
    if (!evidenceId) return;
    setEvidence((current) => current.map((item) => item.id === evidenceId ? { ...item, claimId } : item));
    setClaims((current) => current.map((claim) => claim.id === claimId && !claim.evidenceIds.includes(evidenceId)
      ? { ...claim, evidenceIds: [...claim.evidenceIds, evidenceId] }
      : claim));
    record(`Linked ${INITIAL_EVIDENCE.find((item) => item.id === evidenceId)?.name ?? "source"} to ${claimId}`);
  }

  function reviewEvidence(item, nextStatus) {
    const rationale = (conflictNotes[item.id] ?? "").trim();
    if (nextStatus === "conflicting" && !rationale) {
      setError("Add a short reason before marking this evidence as conflicting.");
      return;
    }
    setError("");
    setEvidence((current) => current.map((source) => source.id === item.id
      ? { ...source, reviewStatus: nextStatus, rationale: nextStatus === "conflicting" ? rationale : "" }
      : source));
    record(`${evidenceStatusLabel(nextStatus)}: ${item.name}`, rationale);
  }

  async function attachSyntheticFile(evidenceId, file) {
    if (!file || file.size < 1 || file.size > 10 * 1024 * 1024) return;
    const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    setEvidence((current) => current.map((item) => item.id === evidenceId ? {
      ...item,
      files: [...(item.files ?? []), { id: crypto.randomUUID(), name: file.name, mimeType: file.type || "application/octet-stream", byteSize: file.size, sha256, uploadedBySubject: "demo-owner", uploadedAt: new Date().toISOString(), file }],
    } : item));
  }

  function removeSyntheticFile(evidenceId, fileId) {
    setEvidence((current) => current.map((item) => item.id === evidenceId ? { ...item, files: (item.files ?? []).filter((file) => file.id !== fileId) } : item));
  }

  function updateObligation(obligation, formData) {
    const nextStatus = String(formData.get("status") ?? obligation.status);
    const assignee = String(formData.get("assignee") ?? obligation.assignee).trim();
    const claimIds = formData.has("replaceClaims") ? formData.getAll("claimId").map(String) : obligation.claimIds;
    const actorRole = documentStatus === "in_review" || documentStatus === "approved" ? "reviewer" : "editor";
    const validTransition = nextStatus === obligation.status || (OBLIGATION_TRANSITIONS[obligation.status] ?? []).includes(nextStatus);
    if (!OBLIGATION_STATUSES.includes(nextStatus) || !validTransition || (actorRole === "reviewer" && nextStatus !== "approved" && nextStatus !== obligation.status)) {
      setError("That obligation transition is not available for the current demo role.");
      return;
    }
    const next = { ...obligation, status: nextStatus, assignee, claimIds };
    const blockers = obligationBlockers(next, claims, evidence);
    if (["ready_for_review", "approved"].includes(nextStatus) && blockers.length) {
      setError(`Address these workboard blockers before moving the obligation forward: ${blockers.join(", ")}.`);
      return;
    }
    setObligations((current) => current.map((item) => item.key === obligation.key ? next : item));
    setError("");
    record(`Updated Annex XI obligation: ${obligation.title}`, JSON.stringify({ from: obligation.status, to: nextStatus, assignee, claimIds }));
  }

  function submitForReview() {
    setError("");
    setDocumentStatus("in_review");
    record("Submitted draft for independent review");
  }

  function addDemoComment(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = reviewNote.trim();
    if (!body) return;
    const item = { id: `comment-${Date.now()}`, targetType: String(form.get("targetType")), targetId: String(form.get("targetId")), body, blocking: form.get("blocking") === "on", resolved: false, parentId: null, author: "Synthetic reviewer" };
    setReviewComments((current) => [...current, item]);
    record("Added anchored review comment", `${item.targetType}:${item.targetId} · ${body}`);
    setReviewNote("");
    event.currentTarget.reset();
  }

  function addDemoSignoff(roleKey) {
    if (signoffs.some((item) => item.roleKey === roleKey)) return;
    setSignoffs((current) => [...current, { roleKey, actor: roleKey === "legal" ? "Synthetic legal reviewer" : "Synthetic technical reviewer", rationale: `Reviewed the ${roleKey} materials in this synthetic demo.`, signedAt: new Date().toISOString() }]);
    record(`Recorded ${roleKey} sign-off`);
  }

  function requestChanges() {
    const note = feedback.trim();
    if (!note) {
      setError("Add review feedback before requesting changes.");
      return;
    }
    setError("");
    setDocumentStatus("changes_requested");
    setFeedback("");
    record("Changes requested", note);
  }

  function approve() {
    const rationale = approvalRationale.trim();
    if (!rationale) {
      setError("Add an approval rationale before approving.");
      return;
    }
    const missing = requiredSignoffs.filter((role) => !signoffs.some((item) => item.roleKey === role));
    if (missing.length) {
      setError(`Required sign-offs are missing: ${missing.join(", ")}.`);
      return;
    }
    if (reviewComments.some((item) => item.blocking && !item.resolved)) {
      setError("Resolve all blocking review comments before approval.");
      return;
    }
    setError("");
    setDocumentStatus("approved");
    setApprovalRationale("");
    setReviewTasks([]);
    setReviewComments(selectedPack.gap ? [{ id: `gap-${Date.now()}`, targetType: "obligation", targetId: selectedPack.gap, body: "Demo gap: add the missing methodology details, attach a source, and resolve this reviewer thread.", blocking: true, resolved: false }] : []);
    setRequiredSignoffs(["legal", "technical"]);
    setSignoffs([]);
    record("Approved document workflow state", `${rationale}\n\nApproval records a reviewer decision; it does not certify accuracy or legal compliance.`);
  }

  function resetDemo() {
    setClaims(selectedPack.data.claims);
    setEvidence(selectedPack.data.evidence);
    setExtractedFacts(selectedPack.data.facts);
    setDraftSections([]);
    setObligations(selectedPack.data.obligations);
    setObligationStatusFilter("all");
    setObligationSectionFilter("all");
    setAudit(INITIAL_AUDIT);
    setDocumentStatus("draft");
    setFeedback("");
    setApprovalRationale("");
    setConflictNotes({});
    setReviewTasks([]);
    setReviewComments([]);
    setRequiredSignoffs(["legal", "technical"]);
    setSignoffs([]);
    setError("");
  }

  function selectDemoPack(packId) {
    const pack = DEMO_PACKS.find((item) => item.id === packId);
    if (!pack) return;
    setSelectedPackId(packId);
    setClaims(pack.data.claims);
    setEvidence(pack.data.evidence);
    setExtractedFacts(pack.data.facts);
    setObligations(pack.data.obligations);
    setDraftSections([]);
    setObligationStatusFilter("all");
    setObligationSectionFilter("all");
    setAudit([{ id: `pack-${pack.id}`, actor: demoPersona, action: `Loaded ${pack.title} synthetic template`, time: "Just now", comment: "Illustrative material only; no API or database is used in this demo." }]);
    setDocumentStatus("draft"); setFeedback(""); setApprovalRationale(""); setConflictNotes({}); setReviewTasks([]); setReviewComments(pack.gap ? [{ id: `gap-${pack.gap}`, targetType: "obligation", targetId: pack.gap, body: "Demo gap: add the missing methodology details, attach a source, and resolve this reviewer thread.", blocking: true, resolved: false }] : []); setRequiredSignoffs(["legal", "technical"]); setSignoffs([]); setError("");
  }

  const statusLabel = documentStatus.replaceAll("_", " ");
  const canEditLinks = documentStatus === "draft" || documentStatus === "changes_requested";
  const obligationRole = documentStatus === "in_review" || documentStatus === "approved" ? "reviewer" : "editor";
  const visibleObligations = obligations.filter((obligation) =>
    (obligationStatusFilter === "all" || obligation.status === obligationStatusFilter) &&
    (obligationSectionFilter === "all" || obligation.section === obligationSectionFilter),
  );

  const demoDocument = {
    documentType: selectedPack.id === "gpai-annex-xi" ? "annex_xi" : selectedPack.id === "annex-xii-downstream" ? "annex_xii" : "annex_iv",
    versionNumber: 1,
    status: documentStatus,
    createdAt: new Date(0).toISOString(),
    content: {
      markdown: claims.map((claim) => `## ${claim.section}\n\n${claim.text}`).join("\n\n"),
      evidenceMap: { claims: claims.map((claim) => ({ id: claim.id, text: claim.text, section: claim.section, origin: "draft_candidate", evidence: [] })) },
    },
    claims: claims.map((claim) => ({ id: claim.id, claimId: claim.id, claimText: claim.text, text: claim.text, section: claim.section, origin: "draft_candidate", evidence: [] })),
    evidence: evidence.flatMap((item) => item.claimId ? [{
      claimId: item.claimId,
      evidenceId: item.id,
      sourceName: item.name,
      sourceLocation: item.location,
      sourceType: "synthetic_demo",
      reviewStatus: item.reviewStatus,
      files: (item.files ?? []).map((file) => ({ id: file.id, fileName: file.name, mimeType: file.mimeType, byteSize: file.byteSize, sha256: file.sha256, uploadedBySubject: file.uploadedBySubject, uploadedAt: file.uploadedAt })),
    }] : []),
    availableEvidence: evidence.map((item) => ({
      id: item.id, sourceName: item.name, sourceLocation: item.location, sourceType: "synthetic_demo", reviewStatus: item.reviewStatus,
      files: (item.files ?? []).map((file) => ({ id: file.id, fileName: file.name, mimeType: file.mimeType, byteSize: file.byteSize, sha256: file.sha256, uploadedBySubject: file.uploadedBySubject, uploadedAt: file.uploadedAt })),
    })),
    audit: audit.map((event) => ({ action: event.action.toLowerCase().includes("approv") ? "approve" : event.action, comment: event.comment, occurredAt: new Date().toISOString() })),
    generationMetadata: {},
  };
  const demoObligations = obligations.map((item) => {
    const linkedClaims = claims.filter((claim) => item.claimIds.includes(claim.id));
    const blockers = obligationBlockers(item, claims, evidence);
    return { key: item.key, title: item.title, section: item.section, status: item.status, assignee: item.assignee, claimCount: linkedClaims.length, evidenceCount: linkedClaims.reduce((count, claim) => count + evidence.filter((source) => claim.evidenceIds.includes(source.id)).length, 0), evidenceFileCount: linkedClaims.reduce((count, claim) => count + evidence.filter((source) => claim.evidenceIds.includes(source.id)).reduce((total, source) => total + (source.files?.length ?? 0), 0), 0), blockers, claims: linkedClaims.map((claim) => ({ claimId: claim.id })) };
  });
  const previousDemoRelease = {
    versionLabel: "2.0",
    obligations: selectedPack.data.obligations.map((item) => ({ ...item, status: item.key === "architecture_design" ? "in_progress" : item.status, claims: item.claimIds.map((claimId) => ({ claimId })) })),
    documents: [{ ...demoDocument, status: "approved", audit: [{ action: "approve", comment: "Prior synthetic release rationale: architecture evidence reviewed.", occurredAt: new Date(0).toISOString() }], evidence: [], availableEvidence: [] }],
  };
  const demoPackageData = buildReviewPackageData({
    workspaceName: "Northstar Model Team (synthetic)",
    model: { name: "Northstar Language Model", providerName: "Example Provider" },
    version: { versionLabel: "2.1", releaseDate: "2026-11-30" },
    document: demoDocument,
    obligations: demoObligations,
    previousRelease: previousDemoRelease,
  });
  const previousDraftSections = [{ obligationKey: "architecture_design", content: "Architecture: decoder-only transformer with 32 layers and hidden size 4,096.", sourceFactIds: ["prior-architecture-source"] }];
  const provenanceChanges = draftSections.flatMap((current) => {
    const previous = previousDraftSections.find((section) => section.obligationKey === current.obligationKey);
    const before = previous?.sourceFactIds ?? [];
    return previous?.content !== current.content || before.join(",") !== current.sourceFactIds.join(",")
      ? [{ obligationKey: current.obligationKey, contentChanged: previous?.content !== current.content, sourcesAdded: current.sourceFactIds.filter((id) => !before.includes(id)), sourcesRemoved: before.filter((id) => !current.sourceFactIds.includes(id)) }]
      : [];
  });

  return (
    <main className="min-h-screen bg-bg px-4 py-6 text-ink sm:px-8 sm:py-10">
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-5">
          <div>
            <Link href="/" className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">JurisAI</Link>
            <p className="mt-3 text-[11px] font-medium uppercase tracking-[0.1em] text-dim">Product walkthrough · synthetic data</p>
            <h1 className="font-serif mt-1 text-3xl font-medium sm:text-4xl">Evidence review</h1>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 rounded-full border border-hairline bg-surface px-3 py-1.5 text-[11px] text-muted">Persona
              <select value={demoPersona} onChange={(event) => setDemoPersona(event.target.value)} className="bg-transparent text-xs font-medium text-ink"><option>Lead AI Engineer</option><option>EU Compliance Officer</option><option>External Counsel</option></select>
            </label>
            <span className="rounded-full border border-[#c8d5cb] bg-accent-tint px-3 py-1.5 text-xs font-medium capitalize text-accent">{statusLabel}</span>
            <button type="button" onClick={resetDemo} className="rounded-md border border-hairline bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-accent">Reset demo</button>
          </div>
        </header>
        <DemoWalkthrough hasPack />

        <section className="mt-6 rounded-lg border border-[#ded8cb] bg-[#f8f5ee] p-4 sm:p-5" aria-label="Demo data notice">
          <div className="flex gap-3">
            <span aria-hidden className="mt-0.5 text-accent">●</span>
            <div>
              <p className="text-sm font-semibold">Everything here is fabricated.</p>
              <p className="mt-1 text-xs leading-5 text-muted">This walkthrough runs only in your browser. It does not call the API, save to a database, contact an AI provider, or use real company evidence. Refreshing resets the example.</p>
            </div>
          </div>
        </section>

        <section className="mt-4 rounded-lg border border-hairline bg-surface p-4" aria-label="Choose synthetic demo pack">
          <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-wide text-accent">Load a template · browser only</p><h2 className="mt-1 text-sm font-semibold">{selectedPack.title}</h2><p className="mt-1 text-xs text-muted">{selectedPack.law} · {selectedPack.description}</p></div><div className="flex flex-wrap gap-2">{DEMO_PACKS.map((pack) => <button type="button" key={pack.id} aria-pressed={selectedPackId === pack.id} onClick={() => selectDemoPack(pack.id)} className={`rounded-full border px-3 py-1.5 text-[11px] font-medium ${selectedPackId === pack.id ? "border-accent bg-accent-tint text-accent" : "border-hairline text-muted"}`}>{pack.label}</button>)}</div></div>
        </section>

        <section className="mt-7 grid gap-4 sm:grid-cols-[1fr_auto_1fr_auto_1fr] sm:items-center" aria-label="Review workflow steps">
          {[
            ["01", "Extract candidate claims"],
            ["02", "Link and review evidence"],
            ["03", "Submit a human decision"],
          ].map(([number, label], index) => (
            <div key={number} className="flex items-center gap-3">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-white">{number}</span>
              <span className="text-xs font-medium text-ink">{label}</span>
              {index < 2 && <span aria-hidden className="hidden text-dim sm:block">→</span>}
            </div>
          ))}
        </section>

        <div className="mt-7 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-6">
            <section className="rounded-lg border border-hairline bg-surface p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline pb-4">
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-dim">Example model · Northstar Language Model</p>
                  <h2 className="font-serif mt-1 text-xl font-medium">{selectedPack.label} draft · v1</h2>
                  <p className="mt-1 text-xs text-muted">Model version 2.1 · synthetic release facts</p>
                </div>
                <span className="rounded border border-hairline px-2.5 py-1 text-[11px] font-medium capitalize text-muted">{statusLabel}</span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6" aria-label="Evidence readiness summary">
                {[
                  [counts.total, "Candidate claims"],
                  [counts.needsEvidence, "Need evidence"],
                  [counts.needsReview, "Awaiting review"],
                  [counts.conflicts, "Conflicts"],
                  [counts.reviewed, "Reviewed"],
                  [counts.fileBacked, "File-backed"],
                ].map(([value, label]) => (
                  <div key={label} className="rounded-md bg-bg px-3 py-2.5">
                    <p className="text-lg font-semibold leading-none">{value}</p>
                    <p className="mt-1.5 text-[10px] leading-4 text-muted">{label}</p>
                  </div>
                ))}
              </div>

              <section className="mt-5 rounded-md border border-hairline bg-bg p-4" aria-label="Synthetic evidence ingestion and drafting">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><h3 className="text-sm font-semibold">Extracted facts &amp; source-linked drafting</h3><p className="mt-1 text-[11px] text-muted">Synthetic text extraction · no AI or real file processing in this demo</p></div>
                  <button type="button" onClick={() => {
                    const grouped = new Map();
                    for (const fact of extractedFacts.filter((item) => item.reviewStatus === "accepted")) {
                      const list = grouped.get(fact.obligationKey) ?? [];
                      list.push(fact);
                      grouped.set(fact.obligationKey, list);
                    }
                    setDraftSections([...grouped].map(([obligationKey, facts]) => ({ obligationKey, content: facts.map((fact) => fact.text).join("\n\n"), sourceFactIds: facts.map((fact) => fact.id) })));
                    record("Generated source-linked synthetic Annex XI sections");
                  }} className="rounded-md bg-accent px-3 py-2 text-[11px] font-semibold text-white">Generate from accepted facts</button>
                </div>
                <ul className="mt-3 space-y-2">{extractedFacts.map((fact) => <li key={fact.id} className="rounded border border-hairline bg-surface p-3">
                  <p className="text-xs leading-5 text-ink">{fact.text}</p>
                  <p className="mt-1 text-[10px] text-muted">{fact.fileName} · SHA-256 {fact.sha256.slice(0, 12)}… · line {fact.lineNumber}, offset {fact.sourceOffset}–{fact.endOffset} · {fact.obligationKey.replaceAll("_", " ")} · deterministic confidence {Math.round(fact.confidence * 100)}%</p>
                  <div className="mt-2 flex items-center gap-2"><span className={`rounded-full border px-2 py-0.5 text-[10px] ${fact.reviewStatus === "accepted" ? "border-[#c8d5cb] bg-accent-tint text-accent" : fact.reviewStatus === "rejected" ? "border-red-200 bg-red-50 text-red-800" : "border-hairline bg-bg text-muted"}`}>{fact.reviewStatus}</span>{fact.reviewStatus === "pending" && <><button type="button" onClick={() => setExtractedFacts((current) => current.map((item) => item.id === fact.id ? { ...item, reviewStatus: "accepted" } : item))} className="rounded bg-accent px-2 py-1 text-[10px] font-semibold text-white">Accept</button><button type="button" onClick={() => setExtractedFacts((current) => current.map((item) => item.id === fact.id ? { ...item, reviewStatus: "rejected" } : item))} className="rounded border border-hairline px-2 py-1 text-[10px]">Reject</button></>}</div>
                </li>)}</ul>
                {draftSections.length > 0 && <div className="mt-4 border-t border-hairline pt-3"><h4 className="text-xs font-semibold">Draft sections · source badges</h4><ul className="mt-2 space-y-2">{draftSections.map((section) => <li key={section.obligationKey} className="rounded border border-hairline bg-surface p-3"><p className="text-[10px] font-semibold uppercase text-accent">{section.obligationKey.replaceAll("_", " ")}</p><p className="mt-1 whitespace-pre-wrap text-xs leading-5">{section.content}</p><p className="mt-2 text-[10px] text-muted">Sources: {section.sourceFactIds.map((id) => extractedFacts.find((fact) => fact.id === id)?.fileName ?? "prior source").join(", ")} · accepted facts only</p></li>)}</ul></div>}
                <p className="mt-3 rounded border border-amber-300 bg-amber-50 p-2 text-[10px] leading-4 text-amber-950">Gap warning: any Annex XI section without an accepted source fact needs evidence or manual drafting. Extracted text may omit context or contain errors; review is required.</p>
                {provenanceChanges.length > 0 && <p className="mt-2 rounded border border-hairline bg-surface p-2 text-[10px] text-muted">Release provenance changes vs v2.0: {provenanceChanges.map((change) => `${change.obligationKey.replaceAll("_", " ")} (${change.contentChanged ? "text changed" : "source links changed"}, +${change.sourcesAdded.length}/-${change.sourcesRemoved.length} sources)`).join("; ")}</p>}
              </section>

              <ReviewPackageDownload packageData={demoPackageData} />

              <ol className="mt-4 space-y-3">
                {claims.map((claim, index) => {
                  const linked = evidence.filter((item) => claim.evidenceIds.includes(item.id));
                  const status = claimStatus(claim, evidence);
                  return (
                    <li id={`demo-claim-${claim.id}`} key={claim.id} className="scroll-mt-6 rounded-md border border-hairline p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-dim">{claim.section}</p>
                          <p className="mt-1 text-sm leading-6 text-ink">{claim.text}</p>
                        </div>
                        <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-medium ${status === "Evidence reviewed" ? "border-[#c8d5cb] bg-accent-tint text-accent" : status === "Conflict found" ? "border-red-200 bg-red-50 text-red-800" : "border-hairline bg-bg text-muted"}`}>{status}</span>
                      </div>
                      <p className="mt-2 text-[10px] text-dim">Draft source: {claim.sourceAnchor} · candidate only, not verified</p>

                      {linked.length > 0 && (
                        <ul className="mt-3 space-y-2">
                          {linked.map((item) => (
                            <li key={item.id} className="rounded-md bg-bg p-3">
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <div>
                                  <p className="text-xs font-semibold">{item.name}</p>
                                  <p className="mt-0.5 text-[10px] text-muted">{item.location}</p>
                                </div>
                                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${evidenceTone(item.reviewStatus)}`}>{evidenceStatusLabel(item.reviewStatus)}</span>
                              </div>
                              <p className="mt-2 text-xs leading-5 text-muted">{item.excerpt}</p>
                              <SyntheticFiles item={item} onRemove={removeSyntheticFile} />
                              <label className="mt-2 block text-[10px] text-muted">Attach synthetic browser-only file
                                <input type="file" accept=".pdf,.txt,.md,.json,.csv,.png,.jpg,.jpeg,.docx" onChange={(event) => { attachSyntheticFile(item.id, event.target.files?.[0]); event.target.value = ""; }} className="mt-1 block max-w-full text-[10px]" />
                              </label>
                              {item.rationale && <p className="mt-2 rounded border border-red-100 bg-white px-2 py-1.5 text-[11px] text-red-800">Reviewer rationale: {item.rationale}</p>}
                              {documentStatus === "in_review" && item.reviewStatus !== "reviewed" && (
                                <div className="mt-3 flex flex-wrap items-end gap-2">
                                  <button type="button" onClick={() => reviewEvidence(item, "reviewed")} className="rounded border border-hairline bg-surface px-2.5 py-1.5 text-[11px] font-medium hover:border-accent">Mark reviewed</button>
                                  {item.reviewStatus !== "conflicting" && <div className="flex min-w-[220px] flex-1 gap-2">
                                    <label className="sr-only" htmlFor={`conflict-${item.id}`}>Reason for conflict</label>
                                    <input id={`conflict-${item.id}`} value={conflictNotes[item.id] ?? ""} onChange={(event) => setConflictNotes((current) => ({ ...current, [item.id]: event.target.value }))} maxLength={500} placeholder="Reason for conflict" className="min-w-0 flex-1 rounded border border-hairline bg-surface px-2 py-1.5 text-[11px]" />
                                    <button type="button" onClick={() => reviewEvidence(item, "conflicting")} className="rounded border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-red-800 hover:bg-red-50">Flag conflict</button>
                                  </div>}
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}

                      {canEditLinks && evidence.some((item) => item.claimId === null) && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <label className="text-[11px] font-medium text-muted" htmlFor={`link-${claim.id}`}>Link synthetic source</label>
                          <select id={`link-${claim.id}`} defaultValue="" onChange={(event) => { linkEvidence(claim.id, event.target.value); event.target.value = ""; }} className="max-w-full rounded border border-hairline bg-bg px-2.5 py-1.5 text-[11px] text-ink">
                            <option value="" disabled>Choose a source…</option>
                            {evidence.filter((item) => item.claimId === null).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                          </select>
                        </div>
                      )}
                      {linked.length === 0 && <p className="mt-3 text-[11px] text-muted">No source linked. This statement still needs supporting evidence.</p>}
                      {index < claims.length - 1 && <hr className="sr-only" />}
                    </li>
                  );
                })}
              </ol>

              <div className="mt-5 border-t border-hairline pt-4">
                {error && <p role="alert" className="mb-3 rounded border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">{error}</p>}
                {documentStatus === "draft" || documentStatus === "changes_requested" ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="max-w-lg text-[11px] leading-5 text-muted">Submission moves this sample to a separate synthetic reviewer. Open evidence items remain visible to them.</p>
                    <button type="button" onClick={submitForReview} className="rounded-md bg-accent px-4 py-2.5 text-xs font-semibold text-white hover:opacity-90">Submit for review →</button>
                  </div>
                ) : documentStatus === "in_review" ? (
                  <div className="space-y-3">
                    <div className="rounded-md border border-hairline bg-bg p-3 text-xs leading-5 text-muted">
                      <span className="font-semibold text-ink">Reviewer checkpoint.</span> {counts.needsEvidence} claims still need evidence, {counts.needsReview} have unreviewed evidence, and {counts.conflicts} have conflicts. A document decision does not establish that remaining claims are accurate or complete.
                    </div>
                    <label className="block text-xs font-medium text-ink" htmlFor="review-feedback">Review feedback · required to request changes
                      <textarea id="review-feedback" value={feedback} onChange={(event) => setFeedback(event.target.value)} maxLength={2000} rows={2} className="mt-1.5 w-full rounded-md border border-hairline bg-bg px-3 py-2 text-xs font-normal" placeholder="Point to the claim or section and describe the change needed." />
                    </label>
                    <label className="block text-xs font-medium text-ink" htmlFor="approval-rationale">Approval rationale · required and saved to review history
                      <textarea id="approval-rationale" value={approvalRationale} onChange={(event) => setApprovalRationale(event.target.value)} maxLength={2000} rows={2} className="mt-1.5 w-full rounded-md border border-hairline bg-bg px-3 py-2 text-xs font-normal" placeholder="Record the review basis and how any open evidence items were handled." />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={requestChanges} className="rounded-md border border-hairline bg-surface px-3.5 py-2 text-xs font-medium hover:border-accent">Request changes</button>
                      <button type="button" onClick={approve} className="rounded-md bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90">Approve workflow state</button>
                    </div>
                  </div>
                ) : documentStatus === "approved" ? (
                  <div role="status" className="rounded-md border border-[#c8d5cb] bg-accent-tint p-3 text-xs leading-5 text-accent">Approved in the demo. The status records a human workflow decision only; it is not legal approval or proof of compliance.</div>
                ) : (
                  <div role="status" className="rounded-md border border-hairline bg-bg p-3 text-xs leading-5 text-muted"><span className="font-semibold text-ink">Changes requested.</span> The model team can add or relink synthetic evidence, then resubmit for another review pass.</div>
                )}
                <div className="mt-4 border-t border-hairline pt-3">
                  <h3 className="text-xs font-semibold text-ink">Multi-reviewer sign-off matrix · synthetic</h3>
                  <p className="mt-1 text-[11px]">{signoffs.length}/{requiredSignoffs.length} required roles signed · {reviewTasks.filter((task) => task.status === "signed_off").length}/{reviewTasks.length} tasks signed off</p>
                  <div className="mt-2 flex flex-wrap gap-2">{requiredSignoffs.map((roleKey) => <div key={roleKey} className="rounded border border-hairline bg-bg p-2 text-[11px]">{roleKey}: {signoffs.some((item) => item.roleKey === roleKey) ? "signed" : "pending"}{!signoffs.some((item) => item.roleKey === roleKey) && <button type="button" onClick={() => addDemoSignoff(roleKey)} className="ml-2 underline">Record demo sign-off</button>}</div>)}</div>
                  <form onSubmit={(event) => { event.preventDefault(); const form = new FormData(event.currentTarget); const task = { id: `task-${Date.now()}`, targetType: String(form.get("targetType")), targetId: String(form.get("targetId")), assignee: String(form.get("assignee")), dueOn: String(form.get("dueOn")) || null, status: "pending" }; setReviewTasks((items) => [...items, task]); record("Assigned synthetic review task", `${task.targetType}:${task.targetId} to ${task.assignee}`); event.currentTarget.reset(); }} className="mt-3 grid gap-2 sm:grid-cols-4">
                    <select name="targetType" className="rounded border border-hairline bg-bg p-1 text-[11px]"><option>obligation</option><option>claim</option><option>draft_section</option></select><input name="targetId" required placeholder="Obligation/claim/section" className="rounded border border-hairline bg-bg p-1 text-[11px]" /><select name="assignee" className="rounded border border-hairline bg-bg p-1 text-[11px]"><option>Technical reviewer</option><option>Legal reviewer</option><option>Model owner</option></select><input name="dueOn" type="date" className="rounded border border-hairline bg-bg p-1 text-[11px]" /><button className="w-fit rounded border border-hairline px-2 py-1 text-[11px]">Assign task</button>
                  </form>
                  {reviewTasks.map((task) => <div key={task.id} className="mt-2 rounded bg-bg p-2 text-[11px]">{task.targetType}:{task.targetId} · {task.assignee} · {task.dueOn ?? "no due date"} · <select value={task.status} onChange={(event) => { const status = event.target.value; setReviewTasks((items) => items.map((item) => item.id === task.id ? { ...item, status } : item)); record("Changed synthetic review task status", `${task.status} → ${status}`); }} className="rounded border border-hairline bg-surface p-1">{["pending", "in_review", "changes_requested", "signed_off"].map((status) => <option key={status}>{status}</option>)}</select></div>)}
                  <form onSubmit={addDemoComment} className="mt-3 grid gap-2 sm:grid-cols-3"><select name="targetType" className="rounded border border-hairline bg-bg p-1 text-[11px]"><option>claim</option><option>obligation</option><option>draft_section</option></select><select name="targetId" className="rounded border border-hairline bg-bg p-1 text-[11px]">{claims.map((claim) => <option key={claim.id} value={claim.id}>{claim.section}</option>)}{obligations.map((obligation) => <option key={obligation.key} value={obligation.key}>{obligation.title}</option>)}</select><input value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} required maxLength={2000} placeholder="Add anchored review note" className="rounded border border-hairline bg-bg p-1 text-[11px]" /><label className="flex items-center gap-2 text-[11px]"><input name="blocking" type="checkbox" />Blocking</label><button className="w-fit rounded border border-hairline px-2 py-1 text-[11px]">Add comment</button></form>
                  {reviewComments.map((comment) => <div key={comment.id} className="mt-2 rounded bg-bg p-2 text-[11px]">{comment.targetType}:{comment.targetId} · {comment.body} · {comment.blocking ? "blocking" : "note"} · {comment.resolved ? "resolved" : "open"}{comment.blocking && <button type="button" onClick={() => { setReviewComments((items) => items.map((item) => item.id === comment.id ? { ...item, resolved: !item.resolved } : item)); record(comment.resolved ? "Reopened synthetic blocker" : "Resolved synthetic blocker"); }} className="ml-2 underline">{comment.resolved ? "Reopen" : "Resolve"}</button>}</div>)}
                </div>
              </div>
            </section>

            <section className="rounded-lg border border-hairline bg-surface p-5 sm:p-6" aria-label="Annex XI obligation workboard">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-dim">Annex XI · synthetic workboard</p>
                  <h2 className="font-serif mt-1 text-xl font-medium">Documentation obligations</h2>
                  <p className="mt-1 max-w-xl text-[11px] leading-5 text-muted">Workflow planning aid only. It does not decide legal applicability or establish compliance.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="text-[10px] text-muted">Status
                    <select value={obligationStatusFilter} onChange={(event) => setObligationStatusFilter(event.target.value)} className="mt-1 block rounded border border-hairline bg-bg px-2 py-1.5 text-[11px]">
                      <option value="all">All statuses</option>{OBLIGATION_STATUSES.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
                    </select>
                  </label>
                  <label className="text-[10px] text-muted">Section
                    <select value={obligationSectionFilter} onChange={(event) => setObligationSectionFilter(event.target.value)} className="mt-1 block rounded border border-hairline bg-bg px-2 py-1.5 text-[11px]">
                      <option value="all">All sections</option>{[...new Set(obligations.map((item) => item.section))].map((section) => <option key={section} value={section}>{section}</option>)}
                    </select>
                  </label>
                </div>
              </div>
              <p className="mt-3 text-[10px] text-dim">Showing {visibleObligations.length} of {obligations.length} · {obligations.filter((item) => obligationBlockers(item, claims, evidence).length).length} with evidence blockers</p>
              <ul className="mt-3 space-y-3">
                {visibleObligations.map((obligation) => {
                  const linkedClaims = claims.filter((claim) => obligation.claimIds.includes(claim.id));
                  const blockers = obligationBlockers(obligation, claims, evidence);
                  const evidenceCount = linkedClaims.reduce((total, claim) => total + evidence.filter((item) => claim.evidenceIds.includes(item.id)).length, 0);
                  const allowedStatuses = [obligation.status, ...(OBLIGATION_TRANSITIONS[obligation.status] ?? [])]
                    .filter((status, index, list) => list.indexOf(status) === index)
                    .filter((status) => status === obligation.status || (obligationRole === "editor" && status !== "approved") || (obligationRole === "reviewer" && status === "approved" && obligation.status === "ready_for_review"));
                  return <li key={obligation.key} className="rounded-md border border-hairline bg-bg p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div><p className="text-[9px] font-semibold uppercase tracking-wide text-dim">{obligation.section}</p><h3 className="mt-1 text-xs font-semibold">{obligation.title}</h3></div>
                      <span className="rounded-full border border-hairline bg-surface px-2 py-1 text-[9px] capitalize">{obligation.status.replaceAll("_", " ")}</span>
                    </div>
                    <p className="mt-2 text-[10px] text-muted">{linkedClaims.length} linked claims · {evidenceCount} evidence records · {obligation.assignee || "Unassigned"}</p>
                    {blockers.length > 0 && <ul className="mt-2 flex flex-wrap gap-1">{blockers.map((blocker) => <li key={blocker} className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[9px] text-amber-950">{blocker}</li>)}</ul>}
                    {linkedClaims.length > 0 && <ul className="mt-2 space-y-1 text-[10px]">{linkedClaims.map((claim) => <li key={claim.id}><a href={`#demo-claim-${claim.id}`} className="text-accent underline decoration-dotted underline-offset-2">{claim.section} · {claim.text.slice(0, 110)}{claim.text.length > 110 ? "…" : ""}</a></li>)}</ul>}
                    <form onSubmit={(event) => { event.preventDefault(); updateObligation(obligation, new FormData(event.currentTarget)); }} className="mt-3 grid gap-2 border-t border-hairline pt-3 sm:grid-cols-2">
                      <label className="text-[10px] text-muted">Status<select name="status" defaultValue={obligation.status} className="mt-1 block w-full rounded border border-hairline bg-surface px-2 py-1.5 text-[10px]">{allowedStatuses.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select></label>
                      {obligationRole === "editor" && <label className="text-[10px] text-muted">Assignee<input name="assignee" defaultValue={obligation.assignee} maxLength={120} placeholder="Team or member" className="mt-1 block w-full rounded border border-hairline bg-surface px-2 py-1.5 text-[10px]" /></label>}
                      {obligationRole === "editor" && <fieldset className="sm:col-span-2"><legend className="text-[10px] text-muted">Map claims</legend><input type="hidden" name="replaceClaims" value="1" /><div className="mt-1 grid gap-1 sm:grid-cols-2">{claims.map((claim) => <label key={claim.id} className="flex gap-2 rounded bg-surface px-2 py-1.5 text-[10px]"><input type="checkbox" name="claimId" value={claim.id} defaultChecked={obligation.claimIds.includes(claim.id)} /><span>{claim.section} · {claim.text.slice(0, 90)}</span></label>)}</div></fieldset>}
                      <button className="w-fit rounded bg-accent px-3 py-1.5 text-[10px] font-semibold text-white">Save obligation</button>
                    </form>
                  </li>;
                })}
              </ul>
            </section>

            <section className="rounded-lg border border-hairline bg-surface p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-dim">Traceability</p>
                  <h2 className="font-serif mt-1 text-xl font-medium">Review history</h2>
                </div>
                <span className="text-xs text-muted">{audit.length} events</span>
              </div>
              <ol className="mt-4 space-y-3">
                {audit.map((event) => (
                  <li key={event.id} className="flex gap-3 border-l border-hairline pl-3">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                        <p className="text-xs font-semibold">{event.action}</p>
                        <time className="text-[10px] text-dim">{event.time}</time>
                      </div>
                      <p className="mt-0.5 text-[10px] text-muted">{event.actor}</p>
                      {event.comment && <p className="mt-1 whitespace-pre-wrap text-[11px] leading-5 text-muted">{event.comment}</p>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <aside className="space-y-4">
            <section className="rounded-lg border border-hairline bg-surface p-5">
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-dim">Review checklist</p>
              <h2 className="font-serif mt-1 text-lg font-medium">What can I verify?</h2>
              <ul className="mt-3 space-y-3 text-xs leading-5 text-muted">
                <li><strong className="text-ink">Claim source:</strong> each candidate points back to a passage in the saved draft.</li>
                <li><strong className="text-ink">Evidence link:</strong> a reviewer can see the source excerpt and its location.</li>
                <li><strong className="text-ink">Independent review:</strong> evidence decisions and document decisions are separate actions.</li>
                <li><strong className="text-ink">Audit record:</strong> links, rationale, and workflow transitions appear in the history.</li>
              </ul>
            </section>

            <section className="rounded-lg border border-hairline bg-surface p-5">
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-dim">Evidence library</p>
              <h2 className="font-serif mt-1 text-lg font-medium">Available sources</h2>
              <ul className="mt-3 space-y-2">
                {evidence.map((item) => (
                  <li key={item.id} className="rounded-md bg-bg p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold">{item.name}</p>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-medium ${evidenceTone(item.reviewStatus)}`}>{evidenceStatusLabel(item.reviewStatus)}</span>
                    </div>
                    <p className="mt-1 text-[10px] text-muted">{item.location}{item.claimId ? ` · linked to ${item.claimId}` : " · not linked"}</p>
                    <SyntheticFiles item={item} onRemove={removeSyntheticFile} />
                  </li>
                ))}
              </ul>
            </section>

            <section className="rounded-lg border border-hairline bg-[#f8f5ee] p-4">
              <p className="text-[11px] font-semibold">Keep the boundary clear</p>
              <p className="mt-1.5 text-[10px] leading-5 text-muted">A source link is traceability, not a finding that the statement is true. A reviewer decision is not legal advice, a compliance determination, or a certification.</p>
            </section>
          </aside>
        </div>

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4 text-[10px] text-dim">
          <span>Local synthetic walkthrough · state resets when this page is refreshed</span>
          <Link href="/" className="font-medium text-accent hover:underline">Back to JurisAI</Link>
        </footer>
      </div>
    </main>
  );
}

function SyntheticFiles({ item, onRemove }) {
  if (!item.files?.length) return null;
  return <ul className="mt-2 space-y-1">{item.files.map((entry) => (
    <li key={entry.id} className="break-all rounded border border-hairline bg-surface p-2 text-[10px] text-muted">
      {entry.name} · {entry.mimeType} · {entry.byteSize} bytes · SHA-256 {entry.sha256.slice(0, 16)}…
      <button type="button" onClick={() => { const url = URL.createObjectURL(entry.file); const anchor = document.createElement("a"); anchor.href = url; anchor.download = entry.name; anchor.click(); URL.revokeObjectURL(url); }} className="ml-2 underline">Download</button>
      <button type="button" onClick={() => onRemove(item.id, entry.id)} className="ml-2 underline">Remove</button>
      <span className="ml-2 text-dim">Browser only</span>
    </li>
  ))}</ul>;
}
