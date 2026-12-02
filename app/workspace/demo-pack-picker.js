"use client";

import { useState } from "react";

const PACKS = [
  { id: "gpai-annex-xi", title: "GPAI Model Dossier", law: "Article 53(1)(a) · Annex XI §1", detail: "Architecture, data provenance, compute, energy, and an intentional bias-method gap." },
  { id: "annex-xii-downstream", title: "Downstream Deployer Disclosure", law: "Article 53(1)(b) · Annex XII", detail: "Integration specs, capability boundaries, formats, and IP-safe limitations." },
  { id: "annex-iv-high-risk", title: "High-Risk SaaS Technical File", law: "Article 11 · Annex IV", detail: "Human oversight, evaluation metrics, and a post-market monitoring plan." },
];

export function DemoPackPicker({ action }) {
  const [open, setOpen] = useState(false);
  return <div className="mt-4">
    <button type="button" onClick={() => setOpen(true)} className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-white">Load EU AI Act Demo Pack</button>
    {open && <div role="presentation" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="demo-packs-title" className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-xl border border-hairline bg-surface p-5 shadow-xl sm:p-7">
        <div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-accent">Synthetic · local private storage</p><h2 id="demo-packs-title" className="font-serif mt-2 text-2xl">Choose a compliance demo pack</h2><p className="mt-2 text-sm text-muted">Creates a private workspace with illustrative evidence, provenance, and review tasks. Demo material is fictional and is not a compliance determination.</p></div><button type="button" aria-label="Close demo packs" onClick={() => setOpen(false)} className="rounded border border-hairline px-3 py-1">×</button></div>
        <div className="mt-5 grid gap-3">{PACKS.map((pack) => <form key={pack.id} action={action} className="rounded-lg border border-hairline p-4"><input type="hidden" name="packId" value={pack.id}/><p className="text-[10px] font-semibold uppercase tracking-wide text-accent">{pack.law}</p><h3 className="mt-1 font-semibold">{pack.title}</h3><p className="mt-1 text-xs leading-5 text-muted">{pack.detail}</p><button className="mt-3 rounded border border-accent px-3 py-1.5 text-xs font-semibold text-accent">Load this pack</button></form>)}</div>
      </section>
    </div>}
  </div>;
}
