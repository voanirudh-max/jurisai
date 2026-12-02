import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, isAuthConfigured, isLocalDevAuthEnabled } from "@/auth";
import { signOutAction, switchLocalPersonaAction } from "@/app/login/actions";
import { backendRequest } from "@/lib/backend/api";
import {
  createModelAction,
  createModelVersionAction,
  createDocumentClaimAction,
  linkClaimEvidenceAction,
  createWorkspaceAction,
  attachClaimEvidenceAction,
  revokeInvitationAction,
  reviewEvidenceAction,
  transitionDocumentAction,
  updateAnnexXIObligationAction,
  uploadEvidenceFileAction,
  deleteEvidenceFileAction,
  reviewExtractedFactAction,
  generateEvidenceDraftSectionsAction,
  loadComplianceDemoPackAction,
} from "./actions";
import { InvitationForm } from "./invitation-form";
import { EvidenceCoverage, summarizeEvidenceCoverage } from "./evidence-coverage";
import { ReleaseComparison } from "./release-comparison";
import { ReviewPackageDownload } from "./review-package-download";
import { buildReviewPackageData } from "./review-package-data";
import { AnnexXIWorkboard } from "./annex-xi-workboard";
import { EvidenceDrafting } from "./evidence-drafting";
import ReviewCollaboration from "./review-collaboration";
import { DemoPackPicker } from "./demo-pack-picker";
import { DemoWalkthrough } from "./demo-walkthrough";

export const dynamic = "force-dynamic";

export default async function WorkspacePage({ searchParams }) {
  if (!isAuthConfigured()) redirect("/login?message=Sign-in%20setup%20is%20not%20finished.");
  const session = await auth();
  if (!session?.user) redirect("/login?message=Sign%20in%20to%20open%20your%20workspace.");
  const params = await searchParams;

  let workspaces = [];
  let apiError = null;
  try {
    workspaces = await backendRequest("/v1/workspaces");
    workspaces = await Promise.all(workspaces.map(async (workspace) => {
      const [models, invitations, members] = await Promise.all([
        backendRequest(`/v1/workspaces/${workspace.id}/models`),
        workspace.role === "owner"
          ? backendRequest(`/v1/workspaces/${workspace.id}/invitations`)
          : Promise.resolve([]),
        backendRequest(`/v1/workspaces/${workspace.id}/members`),
      ]);
      const modelsWithVersions = await Promise.all(models.map(async (model) => {
        const versions = await backendRequest(
          `/v1/workspaces/${workspace.id}/models/${model.id}/versions`,
        );
        const versionsWithDocuments = await Promise.all(versions.map(async (version) => {
          try {
            const releaseArtifacts = await backendRequest(
              `/v1/workspaces/${workspace.id}/models/${model.id}/versions/${version.id}/release-artifacts`,
            );
            return {
              ...releaseArtifacts.current,
              releaseArtifacts,
              obligationsUnavailable: false,
              documentsUnavailable: false,
            };
          } catch {
            return { ...version, documents: [], obligations: null, obligationsUnavailable: true, documentsUnavailable: true };
          }
        }));
        return { ...model, versions: versionsWithDocuments };
      }));
      return { ...workspace, models: modelsWithVersions, invitations, members };
    }));
  } catch (error) {
    apiError = error instanceof Error ? error.message : "The workspace service is unavailable.";
  }

  return (
    <main className="min-h-screen bg-bg px-5 py-10 text-ink sm:px-8">
      <div className="mx-auto max-w-4xl">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-5">
          <div>
            <Link href="/" className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">JurisAI</Link>
            <h1 className="font-serif mt-3 text-3xl font-medium">Workspace</h1>
          </div>
          <form action={signOutAction}><button className="rounded-md border border-hairline px-4 py-2 text-sm">Sign out</button></form>
        </header>

        <section className="mt-8 rounded-lg border border-hairline bg-surface p-5 sm:p-7">
          <p className="text-xs uppercase tracking-[0.1em] text-dim">Signed in as</p>
          <p className="mt-1 text-sm font-medium">{session.user.email ?? session.user.name ?? "JurisAI user"}</p>
          <p className="mt-3 text-sm leading-6 text-muted">Workspace records are managed by the JurisAI API and stored in its PostgreSQL database.</p>
          {isLocalDevAuthEnabled() && <form action={switchLocalPersonaAction} className="mt-4 flex flex-wrap items-end gap-2">
            <label className="text-xs text-muted">Demo persona
              <select name="persona" defaultValue={session.user.devPersona ?? session.user.devRole ?? "owner"} className="mt-1 block rounded-full border border-hairline bg-bg px-3 py-1.5 text-sm text-ink">
                <option value="editor">Lead AI Engineer</option><option value="reviewer">EU Compliance Officer</option><option value="counsel">External Counsel</option><option value="owner">Workspace Owner</option><option value="viewer">Read-only Viewer</option>
              </select>
            </label>
            <button className="rounded border border-hairline px-3 py-1.5 text-xs font-medium">Switch persona</button>
            <span className="text-[11px] text-dim">Local-only seeded account</span>
          </form>}
          {isLocalDevAuthEnabled() && <DemoPackPicker action={loadComplianceDemoPackAction} />}
          <DemoWalkthrough hasPack={Boolean(params?.demoPackLoaded)} />
        </section>

        {params?.error && <p role="alert" className="mt-5 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{params.error}</p>}
        {params?.created && <p role="status" className="mt-5 rounded-md border border-hairline bg-surface p-3 text-sm text-muted">Workspace created. You are its owner.</p>}
        {params?.modelCreated && <p role="status" className="mt-5 rounded-md border border-hairline bg-surface p-3 text-sm text-muted">Model created.</p>}
        {params?.versionCreated && <p role="status" className="mt-5 rounded-md border border-hairline bg-surface p-3 text-sm text-muted">Model version created. It is now available in the generator when generation is enabled.</p>}
        {params?.reviewUpdated && <p role="status" className="mt-5 rounded-md border border-hairline bg-surface p-3 text-sm text-muted">{params.reviewUpdated === "request_changes" ? "Review feedback recorded and changes requested." : params.reviewUpdated === "approve" ? "Document approved." : "Document submitted for review."}</p>}
        {params?.evidenceUpdated && <p role="status" className="mt-5 rounded-md border border-hairline bg-surface p-3 text-sm text-muted">Evidence reference updated.</p>}
        {params?.obligationUpdated && <p role="status" className="mt-5 rounded-md border border-hairline bg-surface p-3 text-sm text-muted">Annex XI obligation updated and recorded in history.</p>}
        {params?.accepted && <p role="status" className="mt-5 rounded-md border border-hairline bg-surface p-3 text-sm text-muted">Invitation accepted. Your workspace membership is active.</p>}

        <section className="mt-10">
          <h2 className="font-serif text-2xl">Your organizations</h2>
          {apiError ? (
            <p role="alert" className="mt-4 rounded-md border border-hairline bg-surface p-4 text-sm leading-6 text-muted">{apiError}</p>
          ) : workspaces.length ? (
            <ul className="mt-4 space-y-3">
              {workspaces.map((workspace) => (
                <li key={workspace.id} className="rounded-lg border border-hairline bg-surface p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="font-medium">{workspace.name}</span>
                    <span className="rounded-full bg-accent-tint px-3 py-1 text-xs font-medium capitalize text-accent">{workspace.role}</span>
                  </div>
                  {workspace.role === "owner" && <>
                    <h3 className="mt-5 text-sm font-semibold">Invite a teammate</h3>
                    <InvitationForm organizationId={workspace.id} />
                    {workspace.invitations.some((invite) => !invite.acceptedAt && !invite.revokedAt) && <>
                      <h3 className="mt-5 text-sm font-semibold">Pending invitations</h3>
                      <ul className="mt-2 space-y-2 text-sm text-muted">{workspace.invitations.filter((invite) => !invite.acceptedAt && !invite.revokedAt).map((invite) => <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2"><span>{invite.email} · {invite.role} · expires {new Date(invite.expiresAt).toLocaleDateString()}</span><form action={revokeInvitationAction.bind(null, workspace.id, invite.id)}><button className="rounded border border-hairline px-2 py-1 text-xs">Revoke</button></form></li>)}</ul>
                    </>}
                  </>}
                  <div className="mt-5 border-t border-hairline pt-5">
                    <h3 className="text-sm font-semibold">Models and versions</h3>
                    {workspace.models.length ? (
                      <ul className="mt-3 space-y-4">
                        {workspace.models.map((model) => (
                          <li key={model.id} className="rounded-md border border-hairline p-4">
                            <p className="text-sm font-medium">{model.name}</p>
                            {model.providerName && <p className="mt-1 text-xs text-muted">Provider: {model.providerName}</p>}
                            <ReleaseComparison versions={model.versions} />
                            {model.versions.length ? (
                              <ul className="mt-3 space-y-3 text-xs text-muted">
                                {model.versions.map((version) => (
                                  <li key={version.id} className="rounded-md bg-bg p-3">
                                    <p className="font-medium text-ink">Version {version.versionLabel}{version.releaseDate ? ` · released ${version.releaseDate}` : ""}</p>
                                    {version.obligationsUnavailable ? (
                                      <p role="alert" className="mt-2 rounded border border-hairline bg-surface p-2 text-xs">Annex XI workboard is temporarily unavailable.</p>
                                    ) : (
                                      <AnnexXIWorkboard
                                        obligations={version.obligations ?? []}
                                        members={workspace.members}
                                        role={workspace.role}
                                        updateAction={updateAnnexXIObligationAction.bind(null, workspace.id, model.id, version.id)}
                                      />
                                    )}
                                    <EvidenceDrafting
                                      evidenceDrafting={version.evidenceDrafting}
                                      diff={version.evidenceDraftingDiff ?? []}
                                      reviewAction={["owner", "reviewer"].includes(workspace.role) ? reviewExtractedFactAction.bind(null, workspace.id, model.id, version.id) : null}
                                      generateAction={["owner", "editor"].includes(workspace.role) ? generateEvidenceDraftSectionsAction.bind(null, workspace.id, model.id, version.id) : null}
                                    />
                                    {version.documentsUnavailable ? (
                                      <p className="mt-2">Drafts and review history are temporarily unavailable.</p>
                                    ) : version.documents.length ? (
                                      <ul className="mt-3 space-y-3">
                                        {version.documents.map((document) => {
                                          const canSubmit = ["owner", "editor"].includes(workspace.role) && ["draft", "changes_requested"].includes(document.status);
                                          const canReview = ["owner", "reviewer"].includes(workspace.role) && document.status === "in_review" && document.createdBySubject !== session.user.id;
                                          const canEditEvidence = ["owner", "editor"].includes(workspace.role) && ["draft", "changes_requested"].includes(document.status);
                                          const attachAction = attachClaimEvidenceAction.bind(null, workspace.id, model.id, version.id, document.id);
                                          const evidenceReviewAction = reviewEvidenceAction.bind(null, workspace.id, model.id, version.id);
                                          const uploadFileAction = uploadEvidenceFileAction.bind(null, workspace.id, model.id, version.id);
                                          const addClaimAction = createDocumentClaimAction.bind(null, workspace.id, model.id, version.id, document.id);
                                          const linkEvidenceAction = linkClaimEvidenceAction.bind(null, workspace.id, model.id, version.id, document.id);
                                          const evidenceSummary = summarizeEvidenceCoverage(document.content, document.claims ?? [], document.evidence ?? []);
                                          const latestChangeRequest = document.audit?.find((event) => event.action === "request_changes" && event.comment);
                                          const reviewPackageData = buildReviewPackageData({
                                            workspaceName: workspace.name,
                                            model,
                                            version,
                                            document,
                                            obligations: version.obligations ?? [],
                                            previousRelease: version.releaseArtifacts?.previous,
                                          });
                                          const preview = typeof document.content?.markdown === "string"
                                            ? `${document.content.markdown.slice(0, 320)}${document.content.markdown.length > 320 ? "…" : ""}`
                                            : "Draft content is unavailable.";
                                          return (
                                            <li key={document.id} className="rounded-md border border-hairline bg-surface p-3">
                                              <div className="flex flex-wrap items-center justify-between gap-2">
                                                <span className="font-semibold text-ink">{({ annex_xi: "Annex XI", annex_xii: "Annex XII", annex_iv: "Annex IV" })[document.documentType] ?? "Technical file"} · draft v{document.versionNumber}</span>
                                                <span className="rounded-full border border-hairline px-2 py-1 capitalize text-ink">{document.status.replaceAll("_", " ")}</span>
                                              </div>
                                              <p className="mt-2 whitespace-pre-wrap leading-5">{preview}</p>
                                              {document.status === "changes_requested" && latestChangeRequest && (
                                                <aside className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
                                                  <p className="font-semibold">Reviewer feedback to address</p>
                                                  <p className="mt-1 whitespace-pre-wrap">{latestChangeRequest.comment}</p>
                                                  <p className="mt-1 text-amber-800">{new Date(latestChangeRequest.occurredAt).toLocaleString()}</p>
                                                </aside>
                                              )}
                                              <EvidenceCoverage
                                                organizationId={workspace.id}
                                                modelId={model.id}
                                                modelVersionId={version.id}
                                                documentId={document.id}
                                                content={document.content}
                                                storedClaims={document.claims ?? []}
                                                evidenceLinks={document.evidence ?? []}
                                                availableEvidence={document.availableEvidence ?? []}
                                                uploadFileAction={canEditEvidence ? uploadFileAction : null}
                                                deleteFileAction={canEditEvidence ? deleteEvidenceFileAction.bind(null, workspace.id, model.id, version.id) : null}
                                                attachAction={canEditEvidence ? attachAction : null}
                                                linkEvidenceAction={canEditEvidence ? linkEvidenceAction : null}
                                                createClaimAction={canEditEvidence ? addClaimAction : null}
                                                reviewAction={canReview ? evidenceReviewAction : null}
                                                canAttach={canEditEvidence}
                                                canReview={canReview}
                                              />
                                              <ReviewPackageDownload packageData={reviewPackageData} />
                                              <ReviewCollaboration organizationId={workspace.id} modelId={model.id} versionId={version.id} documentId={document.id} collaboration={document.collaboration} members={workspace.members} role={workspace.role} />
                                              <p className="mt-2">Created {new Date(document.createdAt).toLocaleString()}</p>
                                              {canSubmit && (
                                                <form action={transitionDocumentAction.bind(null, workspace.id, model.id, version.id, document.id, "submit_for_review")} className="mt-3">
                                                  <button className="rounded-md bg-accent px-3 py-2 text-xs font-semibold text-white">{document.status === "changes_requested" ? "Resubmit for review" : "Submit for review"}</button>
                                                </form>
                                              )}
                                              {canReview && (
                                                <div className="mt-3 flex flex-wrap gap-2">
                                                  <form action={transitionDocumentAction.bind(null, workspace.id, model.id, version.id, document.id, "approve")} className="max-w-md space-y-2">
                                                    <p className="text-xs leading-5 text-muted">Approval records a document review decision; it does not certify evidence completeness or legal compliance. Your rationale is saved in the review history.</p>
                                                    {evidenceSummary.total > 0 && (evidenceSummary.needsEvidence + evidenceSummary.notReviewed + evidenceSummary.conflicting > 0) && (
                                                      <p role="note" className="rounded border border-amber-300 bg-amber-50 p-2 text-xs leading-5 text-amber-950">
                                                        Evidence has open items: {evidenceSummary.needsEvidence} claims need evidence, {evidenceSummary.notReviewed} have unreviewed evidence, and {evidenceSummary.conflicting} have conflicts. Explain how these gaps affect your decision.
                                                      </p>
                                                    )}
                                                    <label className="block text-xs font-medium text-ink">Approval rationale (required)
                                                      <textarea name="comment" required minLength={1} maxLength={2000} rows={3} className="mt-1 w-full rounded-md border border-hairline bg-bg px-3 py-2 text-xs text-ink" placeholder="Record the review basis and how any open evidence items were handled." />
                                                    </label>
                                                    <button className="rounded-md bg-accent px-3 py-2 text-xs font-semibold text-white">Approve</button>
                                                  </form>
                                                  <form action={transitionDocumentAction.bind(null, workspace.id, model.id, version.id, document.id, "request_changes")} className="mt-3 space-y-2">
                                                    <label className="block text-xs font-medium text-ink">What should be changed?
                                                      <textarea name="comment" required maxLength={2000} rows={3} className="mt-1 w-full rounded-md border border-hairline bg-bg px-3 py-2 text-xs text-ink" placeholder="Point to the section or claim and explain what needs review." />
                                                    </label>
                                                    <p className="text-xs text-dim">Keep feedback focused; don’t include secrets or confidential source material.</p>
                                                    <button className="rounded-md border border-hairline px-3 py-2 text-xs font-medium text-ink">Request changes</button>
                                                  </form>
                                                </div>
                                              )}
                                              {document.audit ? (
                                                <details className="mt-3">
                                                  <summary className="cursor-pointer font-medium text-ink">Review history ({document.audit.length})</summary>
                                                  <ul className="mt-2 space-y-1">
                                                    {document.audit.map((event) => (
                                                      <li key={event.id} className="space-y-1">
                                                        <p>{event.action.replaceAll("_", " ")} · {new Date(event.occurredAt).toLocaleString()}</p>
                                                        {event.comment && <p className="whitespace-pre-wrap rounded bg-bg p-2 text-ink">Feedback: {event.comment}</p>}
                                                      </li>
                                                    ))}
                                                  </ul>
                                                </details>
                                              ) : (
                                                <p className="mt-2">Review history unavailable.</p>
                                              )}
                                            </li>
                                          );
                                        })}
                                      </ul>
                                    ) : (
                                      <p className="mt-2">No Annex XI drafts yet.</p>
                                    )}
                                  </li>
                                ))}
                              </ul>
                            ) : <p className="mt-3 text-xs text-muted">No versions yet.</p>}
                            {(workspace.role === "owner" || workspace.role === "editor") && (
                              <form action={createModelVersionAction.bind(null, workspace.id, model.id)} className="mt-4 grid gap-3 sm:grid-cols-[1fr_180px_auto]">
                                <label className="text-xs text-muted">Version label
                                  <input name="versionLabel" required maxLength={120} className="mt-1 w-full rounded-md border border-hairline bg-bg px-3 py-2 text-sm text-ink" placeholder="e.g. 1.0" />
                                </label>
                                <label className="text-xs text-muted">Release date (optional)
                                  <input name="releaseDate" type="date" className="mt-1 w-full rounded-md border border-hairline bg-bg px-3 py-2 text-sm text-ink" />
                                </label>
                                <button type="submit" className="self-end rounded-md border border-hairline px-3 py-2 text-xs font-medium">Add version</button>
                              </form>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : <p className="mt-2 text-xs text-muted">No models yet.</p>}
                    {(workspace.role === "owner" || workspace.role === "editor") && (
                      <form action={createModelAction.bind(null, workspace.id)} className="mt-4 grid gap-3 rounded-md bg-bg p-4 sm:grid-cols-2">
                        <label className="text-xs text-muted">Model name
                          <input name="name" required maxLength={200} className="mt-1 w-full rounded-md border border-hairline bg-surface px-3 py-2 text-sm text-ink" placeholder="Model name" />
                        </label>
                        <label className="text-xs text-muted">Provider name (optional)
                          <input name="providerName" maxLength={200} className="mt-1 w-full rounded-md border border-hairline bg-surface px-3 py-2 text-sm text-ink" placeholder="Provider" />
                        </label>
                        <button type="submit" className="justify-self-start rounded-md bg-accent px-3 py-2 text-xs font-semibold text-white sm:col-span-2">Create model</button>
                      </form>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted">No organization yet. Create a workspace to establish your private tenant.</p>
          )}
        </section>

        {!apiError && workspaces.length === 0 && (
          <form action={createWorkspaceAction} className="mt-5 max-w-lg rounded-lg border border-hairline bg-surface p-5 sm:p-6">
            <label className="block text-sm font-medium" htmlFor="workspace-name">Organization or team name</label>
            <input id="workspace-name" name="name" maxLength={160} required className="mt-2 w-full rounded-md border border-hairline bg-white px-3 py-2.5 text-sm outline-none focus:border-accent" placeholder="e.g. Acme AI" />
            <button className="mt-4 rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-white" type="submit">Create private workspace</button>
          </form>
        )}

        <div className="mt-10 border-t border-hairline pt-5 text-xs leading-5 text-dim">Private evidence uploads are stored on this backend host for development. Upload synthetic or non-confidential files only; production object storage, backups, and retention controls are not configured.</div>
      </div>
    </main>
  );
}
