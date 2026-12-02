"use client";

import { buildReviewPackageArtifacts } from "./review-package-export.js";

function downloadFile({ filename, content, mimeType }) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReviewPackageDownload({ packageData }) {
  function downloadMarkdown() {
    downloadFile(buildReviewPackageArtifacts(packageData)[0]);
  }
  function downloadManifest() {
    downloadFile(buildReviewPackageArtifacts(packageData)[1]);
  }

  return (
    <section className="mt-3 rounded-md border border-hairline bg-bg p-3" aria-label="Download review package">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xs font-semibold text-ink">Export this saved draft</h3>
          <p className="mt-1 max-w-xl text-xs leading-5 text-muted">The review package preserves the draft, claim evidence status, review notes, and version details. Raw generation answers are excluded.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={downloadMarkdown} className="rounded-md bg-accent px-3 py-2 text-xs font-semibold text-white">
            Download review package
          </button>
          <button type="button" onClick={downloadManifest} className="rounded-md border border-hairline px-3 py-2 text-xs font-medium text-ink">
            Download JSON manifest
          </button>
        </div>
      </div>
      <p className="mt-2 text-[11px] leading-5 text-dim">These files contain the saved draft and review metadata. Store and share them according to your organization’s data-handling rules. They are workflow records, not legal advice or proof of compliance.</p>
    </section>
  );
}
