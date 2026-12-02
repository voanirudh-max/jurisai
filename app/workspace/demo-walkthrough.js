"use client";

import { useState } from "react";

const STEPS = ["Load Pack", "Attach Evidence & Resolve Gap", "Quorum Sign-Off", "Export Evidence Manifest"];

export function DemoWalkthrough({ hasPack = false }) {
  const [completed, setCompleted] = useState([hasPack, false, false, false]);
  const done = completed.filter(Boolean).length;
  return <details className="mt-5 rounded-lg border border-hairline bg-bg p-4" open={!hasPack}>
    <summary className="cursor-pointer text-sm font-semibold">Demo Walkthrough <span className="ml-2 text-xs font-normal text-muted">{done}/4 complete · collapse</span></summary>
    <progress className="mt-3 h-1.5 w-full accent-[var(--color-accent)]" max="4" value={done} aria-label={`${done} of 4 demo steps complete`} />
    <ol className="mt-3 grid gap-2 sm:grid-cols-4">{STEPS.map((step, i) => <li key={step}><button type="button" aria-pressed={completed[i]} onClick={() => setCompleted((current) => current.map((value, index) => index === i ? !value : value))} className={`h-full w-full rounded-md border p-3 text-left text-xs ${completed[i] ? "border-accent bg-accent-tint text-accent" : "border-hairline bg-surface text-muted"}`}><span className="mr-2 font-semibold">{completed[i] ? "✓" : i + 1}</span>{step}</button></li>)}</ol>
  </details>;
}
