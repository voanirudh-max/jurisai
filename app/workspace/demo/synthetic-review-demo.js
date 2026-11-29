"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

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

export default function SyntheticReviewDemo() {
  const [claims, setClaims] = useState(INITIAL_CLAIMS);
  const [evidence, setEvidence] = useState(INITIAL_EVIDENCE);
  const [audit, setAudit] = useState(INITIAL_AUDIT);
  const [documentStatus, setDocumentStatus] = useState("draft");
  const [feedback, setFeedback] = useState("");
  const [approvalRationale, setApprovalRationale] = useState("");
  const [conflictNotes, setConflictNotes] = useState({});
  const [error, setError] = useState("");

  const counts = useMemo(() => {
    const tally = { total: claims.length, needsEvidence: 0, needsReview: 0, conflicts: 0, reviewed: 0 };
    for (const claim of claims) {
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
      actor: documentStatus === "draft" || documentStatus === "changes_requested"
        ? "Anirudh · Model team"
        : "Demo reviewer",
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

  function submitForReview() {
    setError("");
    setDocumentStatus("in_review");
    record("Submitted draft for independent review");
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
    setError("");
    setDocumentStatus("approved");
    setApprovalRationale("");
    record("Approved document workflow state", `${rationale}\n\nApproval records a reviewer decision; it does not certify accuracy or legal compliance.`);
  }

  function resetDemo() {
    setClaims(INITIAL_CLAIMS);
    setEvidence(INITIAL_EVIDENCE);
    setAudit(INITIAL_AUDIT);
    setDocumentStatus("draft");
    setFeedback("");
    setApprovalRationale("");
    setConflictNotes({});
    setError("");
  }

  const statusLabel = documentStatus.replaceAll("_", " ");
  const canEditLinks = documentStatus === "draft" || documentStatus === "changes_requested";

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
            <span className="rounded-full border border-[#c8d5cb] bg-accent-tint px-3 py-1.5 text-xs font-medium capitalize text-accent">{statusLabel}</span>
            <button type="button" onClick={resetDemo} className="rounded-md border border-hairline bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-accent">Reset demo</button>
          </div>
        </header>

        <section className="mt-6 rounded-lg border border-[#ded8cb] bg-[#f8f5ee] p-4 sm:p-5" aria-label="Demo data notice">
          <div className="flex gap-3">
            <span aria-hidden className="mt-0.5 text-accent">●</span>
            <div>
              <p className="text-sm font-semibold">Everything here is fabricated.</p>
              <p className="mt-1 text-xs leading-5 text-muted">This walkthrough runs only in your browser. It does not call the API, save to a database, contact an AI provider, or use real company evidence. Refreshing resets the example.</p>
            </div>
          </div>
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
                  <h2 className="font-serif mt-1 text-xl font-medium">Annex XI draft · v1</h2>
                  <p className="mt-1 text-xs text-muted">Model version 2.1 · synthetic release facts</p>
                </div>
                <span className="rounded border border-hairline px-2.5 py-1 text-[11px] font-medium capitalize text-muted">{statusLabel}</span>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label="Evidence readiness summary">
                {[
                  [counts.total, "Candidate claims"],
                  [counts.needsEvidence, "Need evidence"],
                  [counts.needsReview, "Awaiting review"],
                  [counts.conflicts, "Conflicts"],
                  [counts.reviewed, "Reviewed"],
                ].map(([value, label]) => (
                  <div key={label} className="rounded-md bg-bg px-3 py-2.5">
                    <p className="text-lg font-semibold leading-none">{value}</p>
                    <p className="mt-1.5 text-[10px] leading-4 text-muted">{label}</p>
                  </div>
                ))}
              </div>

              <ol className="mt-4 space-y-3">
                {claims.map((claim, index) => {
                  const linked = evidence.filter((item) => claim.evidenceIds.includes(item.id));
                  const status = claimStatus(claim, evidence);
                  return (
                    <li key={claim.id} className="rounded-md border border-hairline p-4">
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
              </div>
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
