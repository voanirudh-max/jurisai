const OBLIGATION_LABELS = {
  model_overview: "General description",
  architecture_design: "Architecture and design",
  training_validation_data: "Training, testing, and validation data",
  evaluation_testing: "Evaluation and testing",
  risk_management: "Risk management",
  cybersecurity: "Cybersecurity",
  compute_training: "Training computation",
  energy_consumption: "Energy consumption",
};

function statusTone(status) {
  if (status === "accepted") return "border-emerald-300 bg-emerald-50 text-emerald-900";
  if (status === "rejected") return "border-red-200 bg-red-50 text-red-800";
  return "border-amber-300 bg-amber-50 text-amber-950";
}

export function EvidenceDrafting({ evidenceDrafting, diff = [], reviewAction, generateAction }) {
  if (!evidenceDrafting) return null;
  const facts = evidenceDrafting.facts ?? [];
  const sections = evidenceDrafting.sections ?? [];
  const warnings = evidenceDrafting.warnings ?? [];
  return (
    <details className="mt-4 rounded-md border border-hairline bg-bg p-3" aria-label="Evidence ingestion and source-linked drafting">
      <summary className="cursor-pointer text-xs font-semibold text-ink">Evidence ingestion &amp; source-linked drafting · {facts.length} extracted passages</summary>
      <p className="mt-2 text-[11px] leading-5 text-muted">Deterministic extraction only. Passages are candidates, not verified facts. Accepting a passage is a human review decision, not proof of accuracy or completeness.</p>
      {warnings.filter((item) => item.warning).length > 0 && <ul className="mt-3 space-y-1" aria-label="Drafting gaps">
        {warnings.filter((item) => item.warning).map((item) => <li key={item.obligationKey} className="rounded border border-amber-300 bg-amber-50 p-2 text-[11px] leading-4 text-amber-950"><strong>{OBLIGATION_LABELS[item.obligationKey] ?? item.obligationKey} gap:</strong> {item.warning}</li>)}
      </ul>}
      {facts.length ? <ul className="mt-3 space-y-2">{facts.map((fact) => <li id={`fact-${fact.id}`} key={fact.id} className="scroll-mt-4 rounded border border-hairline bg-surface p-3">
        <p className="whitespace-pre-wrap text-xs leading-5 text-ink">{fact.passage}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] text-muted">
          <span className={`rounded-full border px-2 py-0.5 ${statusTone(fact.reviewStatus)}`}>{fact.reviewStatus}</span>
          <span>{fact.fileName} · SHA-256 {fact.sha256.slice(0, 12)}…</span>
          <span>{fact.pageNumber ? `page ${fact.pageNumber}` : fact.lineNumber ? `line ${fact.lineNumber}` : `offset ${fact.sourceOffset}–${fact.endOffset}`}</span>
          {fact.obligationKey && <span>{OBLIGATION_LABELS[fact.obligationKey] ?? fact.obligationKey}</span>}
          <span>deterministic confidence {Math.round(fact.confidencePermille / 10)}%</span>
        </div>
        {reviewAction && fact.reviewStatus === "pending" && <div className="mt-2 flex gap-2">
          <form action={reviewAction.bind(null, fact.id)}><input type="hidden" name="reviewStatus" value="accepted" /><button className="rounded bg-accent px-2 py-1 text-[10px] font-semibold text-white">Accept fact</button></form>
          <form action={reviewAction.bind(null, fact.id)}><input type="hidden" name="reviewStatus" value="rejected" /><button className="rounded border border-hairline px-2 py-1 text-[10px]">Reject</button></form>
        </div>}
      </li>)}</ul> : <p className="mt-3 text-xs text-muted">No text passages were extracted. Image-only PDFs and unsupported binary files need manual evidence entry.</p>}
      {generateAction && <form action={generateAction} className="mt-3"><button className="rounded-md bg-accent px-3 py-2 text-xs font-semibold text-white">Generate sections from accepted facts</button></form>}
      <section className="mt-4 border-t border-hairline pt-3">
        <h4 className="text-xs font-semibold text-ink">Source-linked Annex XI sections ({sections.length})</h4>
        {sections.length ? <ul className="mt-2 space-y-2">{sections.map((section) => <li key={section.id} className="rounded border border-hairline bg-surface p-3">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-accent">{OBLIGATION_LABELS[section.obligationKey] ?? section.obligationKey}</p>
          <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-ink">{section.content}</p>
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Section provenance">{section.sourceFactIds.map((factId) => {
            const fact = facts.find((item) => item.id === factId);
            return fact ? <li key={factId}><a href={`#fact-${fact.id}`} className="inline-flex rounded-full border border-hairline bg-bg px-2 py-1 text-[9px] text-muted underline decoration-dotted underline-offset-2">{fact.fileName} · SHA {fact.sha256.slice(0, 8)}… · {fact.pageNumber ? `p.${fact.pageNumber}` : fact.lineNumber ? `L${fact.lineNumber}` : `@${fact.sourceOffset}`} · {fact.reviewStatus}</a></li> : null;
          })}</ul>
          <p className="mt-2 text-[10px] text-muted">updated {new Date(section.updatedAt).toLocaleString()}</p>
        </li>)}</ul> : <p className="mt-2 text-xs text-muted">No sections drafted yet. Accept source facts first, then generate a draft.</p>}
      </section>
      {diff.length > 0 && <section className="mt-4 border-t border-hairline pt-3">
        <h4 className="text-xs font-semibold text-ink">Provenance changes from prior release ({diff.length})</h4>
        <ul className="mt-2 space-y-1 text-[11px] text-muted">{diff.map((item) => <li key={item.obligationKey}>{OBLIGATION_LABELS[item.obligationKey] ?? item.obligationKey}: {item.contentChanged ? "section text changed" : "provenance changed"}; {item.sourcesAdded.length} source(s) added, {item.sourcesRemoved.length} removed</li>)}</ul>
      </section>}
    </details>
  );
}
