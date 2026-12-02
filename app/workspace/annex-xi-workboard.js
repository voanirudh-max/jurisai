"use client";

import { useMemo, useState } from "react";

const STATUS_LABELS = {
  missing: "Missing",
  in_progress: "In progress",
  ready_for_review: "Ready for review",
  approved: "Approved",
};

const BLOCKER_LABELS = {
  claims_missing: "No linked claims",
  evidence_missing: "Claim needs evidence",
  evidence_unreviewed: "Evidence not reviewed",
  evidence_conflicting: "Conflicting evidence",
};

const TRANSITIONS = {
  missing: ["in_progress"],
  in_progress: ["missing", "ready_for_review"],
  ready_for_review: ["in_progress", "approved"],
  approved: ["in_progress"],
};

export function AnnexXIWorkboard({ obligations, members = [], role, updateAction }) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [sectionFilter, setSectionFilter] = useState("all");
  const sections = useMemo(() => [...new Set(obligations.map((item) => item.section))], [obligations]);
  const visible = obligations.filter((item) =>
    (statusFilter === "all" || item.status === statusFilter) &&
    (sectionFilter === "all" || item.section === sectionFilter),
  );
  const canManage = role === "owner" || role === "editor";
  const canApprove = role === "owner" || role === "reviewer";

  const docLabel = obligations.some((item) => item.section?.includes("Annex XII")) ? "Annex XII" : obligations.some((item) => item.section?.includes("Annex IV")) ? "Annex IV" : "Annex XI";
  if (!obligations.length) return null;
  return (
    <section className="mt-4 rounded-md border border-hairline bg-surface p-3" aria-label="Compliance obligation workboard">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ink">{docLabel} workboard</h3>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-muted">Track documentation work for this model version. Statuses are internal workflow markers and do not determine legal applicability or compliance.</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[11px] text-muted">Filter by status
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="mt-1 block rounded border border-hairline bg-bg px-2 py-1.5 text-xs text-ink">
              <option value="all">All statuses</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="text-[11px] text-muted">Filter by section
            <select value={sectionFilter} onChange={(event) => setSectionFilter(event.target.value)} className="mt-1 block max-w-52 rounded border border-hairline bg-bg px-2 py-1.5 text-xs text-ink">
              <option value="all">All sections</option>
              {sections.map((section) => <option key={section} value={section}>{section}</option>)}
            </select>
          </label>
        </div>
      </div>
      <p className="mt-3 text-[11px] text-dim">Showing {visible.length} of {obligations.length} obligations · {obligations.filter((item) => item.blockers.length).length} with evidence blockers</p>
      <ul className="mt-3 grid gap-3">
        {visible.map((item) => {
          const canEditThis = role === "owner" || (role === "editor" && item.status !== "approved");
          const canApproveThis = role === "owner" || (role === "reviewer" && item.status === "ready_for_review");
          const canEditClaims = canEditThis && item.documentId && ["draft", "changes_requested"].includes(item.documentStatus);
          const nextStatuses = [item.status, ...(TRANSITIONS[item.status] ?? [])]
            .filter((status, index, values) => values.indexOf(status) === index)
            .filter((status) => status !== "approved" || canApprove)
            .filter((status) => status === item.status || role === "owner" || (role === "editor" && status !== "approved" && item.status !== "approved") || (role === "reviewer" && status === "approved" && item.status === "ready_for_review"));
          return (
            <li key={item.key} className="rounded border border-hairline bg-bg p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-dim">{item.section}</p>
                  <h4 className="mt-1 text-xs font-semibold text-ink">{item.title}</h4>
                </div>
                <span className={`rounded-full border px-2 py-1 text-[10px] font-semibold ${item.blockers.length ? "border-amber-300 bg-amber-50 text-amber-950" : item.status === "approved" ? "border-[#c8d5cb] bg-accent-tint text-accent" : item.status === "ready_for_review" ? "border-blue-200 bg-blue-50 text-blue-900" : "border-hairline bg-surface text-ink"}`}>{item.blockers.length ? "Needs Evidence" : item.status === "approved" ? "Verified" : item.status === "ready_for_review" ? "Pending Sign-Off" : STATUS_LABELS[item.status] ?? item.status}</span>
              </div>
              <p className="mt-2 text-xs leading-5 text-muted">{item.description}</p>
              <p className="mt-2 text-[11px] text-muted">{item.claimCount} linked claims · {item.evidenceCount} evidence records · {item.evidenceFileCount ?? 0} attached files</p>
              {item.blockers.length > 0 && <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Obligation blockers">
                {item.blockers.map((blocker) => <li key={blocker} className="rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] text-amber-950">{BLOCKER_LABELS[blocker] ?? blocker}</li>)}
              </ul>}
              {item.claims.length > 0 && <ul className="mt-2 space-y-1 text-[11px]">
                {item.claims.map((claim) => <li key={claim.claimId}><a className="text-accent underline decoration-dotted underline-offset-2" href={`#claim-${item.documentId ? `${item.documentId}-` : ""}${encodeURIComponent(claim.claimId)}`}>{claim.section || item.section} · {claim.text.slice(0, 130)}{claim.text.length > 130 ? "…" : ""}</a> <span className="text-dim">({claim.evidenceCount} evidence · {claim.evidenceFileCount ?? 0} files)</span></li>)}
              </ul>}
              {(canEditThis || canApproveThis) && <form action={updateAction.bind(null, item.key)} className="mt-3 grid gap-2 border-t border-hairline pt-3 sm:grid-cols-2">
                {item.documentId && <input type="hidden" name="documentId" value={item.documentId} />}
                <label className="text-[11px] text-muted">Status
                  <select name="status" defaultValue={item.status} disabled={nextStatuses.length < 2} className="mt-1 block w-full rounded border border-hairline bg-surface px-2 py-1.5 text-xs text-ink disabled:opacity-70">
                    {nextStatuses.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
                  </select>
                </label>
                {canManage && <label className="text-[11px] text-muted">Assigned to
                  <select name="assigneeSubject" defaultValue={item.assigneeSubject ?? ""} className="mt-1 block w-full rounded border border-hairline bg-surface px-2 py-1.5 text-xs text-ink">
                    <option value="">Unassigned</option>
                    {members.map((member) => <option key={member.subject} value={member.subject}>{member.role} · {member.subject}</option>)}
                  </select>
                </label>}
                {canEditClaims && item.allClaims.length > 0 && <fieldset className="sm:col-span-2">
                  <legend className="text-[11px] font-medium text-muted">Claims mapped to this obligation</legend>
                  <input type="hidden" name="replaceClaims" value="1" />
                  <div className="mt-1 grid gap-1 sm:grid-cols-2">
                    {item.allClaims.map((claim) => <label key={claim.claimId} className="flex gap-2 rounded bg-surface px-2 py-1.5 text-[11px] text-ink">
                      <input type="checkbox" name="claimId" value={claim.claimId} defaultChecked={item.claims.some((linked) => linked.claimId === claim.claimId)} />
                      <span>{claim.section} · {claim.text.slice(0, 100)}{claim.text.length > 100 ? "…" : ""}</span>
                    </label>)}
                  </div>
                </fieldset>}
                <button className="w-fit rounded bg-accent px-3 py-1.5 text-[11px] font-semibold text-white">Save obligation</button>
              </form>}
              {item.audit?.length > 0 && <details className="mt-3 border-t border-hairline pt-2 text-[10px] text-muted">
                <summary className="cursor-pointer font-medium text-ink">Update history ({item.audit.length})</summary>
                <ul className="mt-2 space-y-2">
                  {item.audit.map((event) => <li key={event.id} className="rounded bg-surface p-2">
                    <p>{new Date(event.occurredAt).toLocaleString()} · {event.actorSubject} · obligation updated</p>
                    {event.comment && <pre className="mt-1 whitespace-pre-wrap font-sans">{formatAuditComment(event.comment)}</pre>}
                  </li>)}
                </ul>
              </details>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function formatAuditComment(comment) {
  try {
    const parsed = JSON.parse(comment);
    const from = parsed.before?.status ?? "unchanged";
    const to = parsed.after?.status ?? from;
    const beforeClaims = parsed.before?.claimIds?.length;
    const afterClaims = parsed.after?.claimIds?.length;
    return `Status: ${STATUS_LABELS[from] ?? from} → ${STATUS_LABELS[to] ?? to}${beforeClaims !== undefined ? ` · linked claims: ${beforeClaims} → ${afterClaims}` : ""}`;
  } catch {
    return comment;
  }
}
