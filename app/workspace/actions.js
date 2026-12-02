"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { isAuthConfigured } from "@/auth";
import { backendRequest } from "@/lib/backend/api";

export async function createWorkspaceAction(formData) {
  if (!isAuthConfigured()) redirect("/login");
  const name = String(formData.get("name") ?? "").trim();
  if (!name || name.length > 160) {
    redirect("/workspace?error=Workspace%20name%20must%20be%201-160%20characters.");
  }

  try {
    await backendRequest("/v1/workspaces", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the workspace.";
    redirect(`/workspace?error=${encodeURIComponent(message)}`);
  }
  redirect("/workspace?created=1");
}

export async function loadComplianceDemoPackAction(formData) {
  if (!isAuthConfigured()) redirect("/login");
  const packId = String(formData.get("packId") ?? "");
  if (!["gpai-annex-xi", "annex-xii-downstream", "annex-iv-high-risk"].includes(packId)) redirect("/workspace?error=Choose%20a%20valid%20demo%20pack.");
  try {
    await backendRequest("/v1/workspaces/demo-packs", { method: "POST", body: JSON.stringify({ packId }) });
  } catch (error) {
    redirect(`/workspace?error=${encodeURIComponent(error instanceof Error ? error.message : "Could not load demo pack.")}`);
  }
  revalidatePath("/workspace");
  redirect("/workspace?demoPackLoaded=1");
}

export async function createModelAction(organizationId, formData) {
  const name = String(formData.get("name") ?? "").trim();
  const providerName = String(formData.get("providerName") ?? "").trim();
  if (!name || name.length > 200 || providerName.length > 200) {
    redirect("/workspace?error=Model%20name%20and%20provider%20must%20be%20under%20200%20characters.");
  }

  try {
    await backendRequest(`/v1/workspaces/${organizationId}/models`, {
      method: "POST",
      body: JSON.stringify({ name, ...(providerName ? { providerName } : {}) }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the model.";
    redirect(`/workspace?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/workspace");
  redirect("/workspace?modelCreated=1");
}

export async function createModelVersionAction(organizationId, modelId, formData) {
  const versionLabel = String(formData.get("versionLabel") ?? "").trim();
  const releaseDate = String(formData.get("releaseDate") ?? "").trim();
  if (!versionLabel || versionLabel.length > 120 ||
      (releaseDate && !/^\d{4}-\d{2}-\d{2}$/.test(releaseDate))) {
    redirect("/workspace?error=Enter%20a%20version%20label%20and%20a%20valid%20optional%20release%20date.");
  }

  try {
    await backendRequest(
      `/v1/workspaces/${organizationId}/models/${modelId}/versions`,
      {
        method: "POST",
        body: JSON.stringify({
          versionLabel,
          ...(releaseDate ? { releaseDate } : {}),
        }),
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create the model version.";
    redirect(`/workspace?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/workspace");
  redirect("/workspace?versionCreated=1");
}

export async function transitionDocumentAction(
  organizationId,
  modelId,
  modelVersionId,
  documentId,
  action,
  formData,
) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (
    ![organizationId, modelId, modelVersionId, documentId].every((id) => uuid.test(id)) ||
    !["submit_for_review", "request_changes", "approve"].includes(action)
  ) {
    redirect("/workspace?error=Invalid%20document%20review%20action.");
  }
  const session = await auth();
  if (!session?.user) redirect("/login");

  const comment = action === "request_changes" || action === "approve"
    ? String(formData?.get("comment") ?? "").trim()
    : undefined;
  if (action === "request_changes" && (!comment || comment.length > 2000)) {
    redirect("/workspace?error=Add%20review%20feedback%20(up%20to%202000%20characters)%20before%20requesting%20changes.");
  }
  if (action === "approve" && (!comment || comment.length > 2000)) {
    redirect("/workspace?error=Add%20an%20approval%20rationale%20(up%20to%202000%20characters)%20before%20approving.");
  }

  try {
    await backendRequest(
      `/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/documents/${documentId}/transitions`,
      {
        method: "POST",
        body: JSON.stringify({ action, ...(comment ? { comment } : {}) }),
      },
    );
  } catch {
    redirect("/workspace?error=Document%20review%20action%20was%20denied%20or%20could%20not%20be%20completed.");
  }
  revalidatePath("/workspace");
  redirect(`/workspace?reviewUpdated=${encodeURIComponent(action)}`);
}

export async function reviewCollaborationAction(organizationId, modelId, modelVersionId, documentId, endpoint, formData) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (![organizationId, modelId, modelVersionId, documentId].every((id) => uuid.test(id))) redirect("/workspace?error=Invalid%20review%20scope.");
  const targetType = String(formData.get("targetType") ?? "");
  const targetId = String(formData.get("targetId") ?? "").trim();
  let body;
  if (endpoint === "task") body = { targetType, targetId, assigneeSubject: String(formData.get("assigneeSubject") ?? "").trim(), dueOn: String(formData.get("dueOn") ?? "") || undefined };
  else if (endpoint === "comment") body = { targetType, targetId, body: String(formData.get("body") ?? "").trim(), blocking: formData.get("blocking") === "on", parentCommentId: String(formData.get("parentCommentId") ?? "") || undefined };
  else if (endpoint === "requirements") body = { requirements: [{ roleKey: String(formData.get("roleKey") ?? "").trim(), requiredCount: Number(formData.get("requiredCount") ?? 1) }] };
  else body = { roleKey: String(formData.get("roleKey") ?? "").trim(), rationale: String(formData.get("rationale") ?? "").trim() };
  try {
    const path = endpoint === "task" ? `/documents/${documentId}/review-tasks` : endpoint === "comment" ? `/documents/${documentId}/review-comments` : endpoint === "requirements" ? `/review-signoff-requirements` : `/review-signoffs`;
    await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}${path}`, { method: endpoint === "requirements" ? "PUT" : "POST", body: JSON.stringify(body) });
  } catch { redirect("/workspace?error=Review%20collaboration%20update%20was%20denied%20or%20could%20not%20be%20completed."); }
  revalidatePath("/workspace");
  redirect("/workspace?reviewUpdated=collaboration");
}

export async function reviewTaskStatusAction(organizationId, modelId, modelVersionId, taskId, formData) {
  const status = String(formData.get("status") ?? "");
  try { await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/review-tasks/${taskId}`, { method: "PATCH", body: JSON.stringify({ status }) }); }
  catch { redirect("/workspace?error=Task%20status%20could%20not%20be%20updated."); }
  revalidatePath("/workspace");
  redirect("/workspace?reviewUpdated=task");
}

export async function reviewCommentResolutionAction(organizationId, modelId, modelVersionId, commentId, resolved) {
  try { await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/review-comments/${commentId}/resolution`, { method: "PATCH", body: JSON.stringify({ resolved }) }); }
  catch { redirect("/workspace?error=Comment%20resolution%20could%20not%20be%20updated."); }
  revalidatePath("/workspace");
  redirect("/workspace?reviewUpdated=comment");
}

export async function attachClaimEvidenceAction(organizationId, modelId, modelVersionId, documentId, claimId, formData) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const sourceName = String(formData.get("sourceName") ?? "").trim();
  const sourceLocation = String(formData.get("sourceLocation") ?? "").trim();
  if (![organizationId, modelId, modelVersionId, documentId].every((id) => uuid.test(id)) ||
      !claimId || claimId.length > 120 || !sourceName || sourceName.length > 200 ||
      !sourceLocation || sourceLocation.length > 240) {
    redirect("/workspace?error=Enter%20a%20claim%20and%20source%20reference%20within%20the%20shown%20limits.");
  }
  try {
    await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/documents/${documentId}/claims/${encodeURIComponent(claimId)}/evidence`, {
      method: "POST",
      body: JSON.stringify({ sourceName, sourceLocation }),
    });
  } catch {
    redirect("/workspace?error=Evidence%20reference%20could%20not%20be%20attached.%20Check%20the%20draft%20claim%20and%20your%20role.");
  }
  revalidatePath("/workspace");
  redirect("/workspace?evidenceUpdated=1");
}

export async function linkClaimEvidenceAction(organizationId, modelId, modelVersionId, documentId, claimId, formData) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const evidenceId = String(formData.get("evidenceId") ?? "").trim();
  if (![organizationId, modelId, modelVersionId, documentId, evidenceId].every((id) => uuid.test(id)) ||
      !/^[A-Za-z0-9._:-]{1,120}$/.test(claimId)) {
    redirect("/workspace?error=Choose%20an%20evidence%20item%20and%20claim%20to%20link.");
  }
  try {
    await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/documents/${documentId}/claims/${encodeURIComponent(claimId)}/evidence`, {
      method: "POST",
      body: JSON.stringify({ evidenceId }),
    });
  } catch {
    redirect("/workspace?error=Evidence%20could%20not%20be%20linked.%20Check%20the%20document%20and%20model%20version.");
  }
  revalidatePath("/workspace");
  redirect("/workspace?evidenceUpdated=1");
}

export async function createDocumentClaimAction(organizationId, modelId, modelVersionId, documentId, formData) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const claimId = String(formData.get("claimId") ?? "").trim();
  const claimText = String(formData.get("claimText") ?? "").trim();
  const section = String(formData.get("section") ?? "").trim();
  const ruleCitation = String(formData.get("ruleCitation") ?? "").trim();
  const ruleVersion = String(formData.get("ruleVersion") ?? "").trim();
  if (![organizationId, modelId, modelVersionId, documentId].every((id) => uuid.test(id)) ||
      !/^[A-Za-z0-9._:-]{1,120}$/.test(claimId) || !claimText || claimText.length > 2000 ||
      !section || section.length > 160 || ruleCitation.length > 180 || ruleVersion.length > 80) {
    redirect("/workspace?error=Enter%20a%20claim%2C%20section%2C%20and%20valid%20optional%20rule%20details.");
  }
  try {
    await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/documents/${documentId}/claims`, {
      method: "POST",
      body: JSON.stringify({ claimId, claimText, section, ...(ruleCitation ? { ruleCitation } : {}), ...(ruleVersion ? { ruleVersion } : {}) }),
    });
  } catch {
    redirect("/workspace?error=Claim%20could%20not%20be%20added.%20Check%20the%20claim%20ID%20and%20document%20status.");
  }
  revalidatePath("/workspace");
  redirect("/workspace?evidenceUpdated=1");
}

export async function reviewEvidenceAction(organizationId, modelId, modelVersionId, evidenceId, formData) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const status = String(formData.get("status") ?? "");
  const comment = String(formData.get("comment") ?? "").trim();
  if (![organizationId, modelId, modelVersionId, evidenceId].every((id) => uuid.test(id)) ||
      !["reviewed", "conflicting"].includes(status) || comment.length > 2000 ||
      (status === "conflicting" && !comment)) {
    redirect("/workspace?error=Invalid%20evidence%20review%20action.");
  }
  try {
    await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/evidence/${evidenceId}/review`, {
      method: "POST",
      body: JSON.stringify({ status, ...(comment ? { comment } : {}) }),
    });
  } catch {
    redirect("/workspace?error=Evidence%20review%20could%20not%20be%20saved.%20Only%20workspace%20reviewers%20and%20owners%20can%20review.");
  }
  revalidatePath("/workspace");
  redirect("/workspace?evidenceUpdated=1");
}

export async function uploadEvidenceFileAction(organizationId, modelId, modelVersionId, evidenceId, formData) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const file = formData.get("file");
  if (![organizationId, modelId, modelVersionId, evidenceId].every((id) => uuid.test(id)) || !(file instanceof File) || file.size < 1 || file.size > 10 * 1024 * 1024) {
    redirect("/workspace?error=Choose%20a%20file%20up%20to%2010%20MB.");
  }
  const upload = new FormData();
  upload.set("file", file, file.name);
  try {
    await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/evidence/${evidenceId}/files`, { method: "POST", body: upload });
  } catch {
    redirect("/workspace?error=File%20upload%20failed.%20Check%20the%20file%20type%20and%20your%20workspace%20role.");
  }
  revalidatePath("/workspace");
  redirect("/workspace?evidenceUpdated=1");
}

export async function deleteEvidenceFileAction(organizationId, modelId, modelVersionId, evidenceId, fileId) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (![organizationId, modelId, modelVersionId, evidenceId, fileId].every((id) => uuid.test(id))) redirect("/workspace?error=Invalid%20file%20reference.");
  try {
    await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/evidence/${evidenceId}/files/${fileId}`, { method: "DELETE" });
  } catch {
    redirect("/workspace?error=File%20could%20not%20be%20removed.");
  }
  revalidatePath("/workspace");
  redirect("/workspace?evidenceUpdated=1");
}

export async function reviewExtractedFactAction(organizationId, modelId, modelVersionId, factId, formData) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const reviewStatus = String(formData.get("reviewStatus") ?? "");
  if (![organizationId, modelId, modelVersionId, factId].every((id) => uuid.test(id)) || !["accepted", "rejected"].includes(reviewStatus)) redirect("/workspace?error=Invalid%20extracted%20fact%20review.");
  try {
    await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/evidence-facts/${factId}/review`, { method: "POST", body: JSON.stringify({ reviewStatus }) });
  } catch {
    redirect("/workspace?error=Fact%20review%20failed.%20Only%20workspace%20owners%20and%20reviewers%20can%20decide%20facts.");
  }
  revalidatePath("/workspace");
  redirect("/workspace?evidenceUpdated=1");
}

export async function generateEvidenceDraftSectionsAction(organizationId, modelId, modelVersionId) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (![organizationId, modelId, modelVersionId].every((id) => uuid.test(id))) redirect("/workspace?error=Invalid%20draft%20generation%20request.");
  try {
    await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/evidence-drafting/generate`, { method: "POST" });
  } catch {
    redirect("/workspace?error=Section%20drafting%20failed.%20Review%20source%20facts%20and%20workspace%20permissions.");
  }
  revalidatePath("/workspace");
  redirect("/workspace?evidenceUpdated=1");
}

export async function updateAnnexXIObligationAction(organizationId, modelId, modelVersionId, obligationKey, formData) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const allowedKeys = ["model_overview", "architecture_design", "training_validation_data", "evaluation_testing", "risk_management", "cybersecurity", "compute_training", "energy_consumption"];
  const allowedStatuses = ["missing", "in_progress", "ready_for_review", "approved"];
  const documentId = String(formData.get("documentId") ?? "").trim();
  const status = String(formData.get("status") ?? "");
  const assigneeSubject = String(formData.get("assigneeSubject") ?? "");
  const claimIds = formData.getAll("claimId").map((value) => String(value));
  if (![organizationId, modelId, modelVersionId].every((id) => uuid.test(id)) ||
      (documentId && !uuid.test(documentId)) || !allowedKeys.includes(obligationKey) ||
      !allowedStatuses.includes(status) || claimIds.length > 100 ||
      claimIds.some((claimId) => !/^[A-Za-z0-9._:-]{1,120}$/.test(claimId)) || assigneeSubject.length > 255) {
    redirect("/workspace?error=Invalid%20Annex%20XI%20obligation%20update.");
  }
  const session = await auth();
  if (!session?.user) redirect("/login");
  try {
    await backendRequest(`/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/annex-xi-obligations/${obligationKey}`, {
      method: "PATCH",
      body: JSON.stringify({
        status,
        ...(formData.has("assigneeSubject") ? { assigneeSubject: assigneeSubject || null } : {}),
        ...(documentId ? { documentId } : {}),
        ...(formData.has("replaceClaims") ? { claimIds } : {}),
      }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Obligation update was denied or could not be saved.";
    redirect(`/workspace?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/workspace");
  redirect("/workspace?obligationUpdated=1");
}

export async function createInvitationAction(organizationId, _previousState, formData) {
  const session = await auth();
  if (!session?.user) return { error: "Sign in to invite a workspace member." };
  const email = String(formData.get("email") ?? "").trim();
  const role = String(formData.get("role") ?? "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320 || !["editor", "reviewer", "viewer"].includes(role)) {
    return { error: "Enter a valid email and choose an available role." };
  }

  try {
    const invitation = await backendRequest(`/v1/workspaces/${organizationId}/invitations`, {
      method: "POST",
      body: JSON.stringify({ email, role }),
    });
    const requestHeaders = await headers();
    const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
    const protocol = requestHeaders.get("x-forwarded-proto") ?? "https";
    const origin = process.env.AUTH_URL ?? (host ? `${protocol}://${host}` : "http://localhost:3000");
    return {
      inviteUrl: `${origin}/workspace/invitations/accept#token=${encodeURIComponent(invitation.token)}`,
      email: invitation.email,
      role: invitation.role,
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not create the invitation." };
  }
}

export async function acceptInvitationAction(formData) {
  const session = await auth();
  if (!session?.user) redirect("/login?message=Sign%20in%20to%20accept%20the%20invitation.");
  const token = String(formData.get("token") ?? "").trim();
  if (!token) redirect("/workspace/invitations/accept?error=Invitation%20token%20is%20missing.");
  try {
    await backendRequest("/v1/invitations/accept", { method: "POST", body: JSON.stringify({ token }) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not accept the invitation.";
    redirect(`/workspace/invitations/accept?error=${encodeURIComponent(message)}`);
  }
  redirect("/workspace?accepted=1");
}

export async function revokeInvitationAction(organizationId, invitationId) {
  const session = await auth();
  if (!session?.user) redirect("/login");
  try {
    await backendRequest(`/v1/workspaces/${organizationId}/invitations/${invitationId}`, { method: "DELETE" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not revoke the invitation.";
    redirect(`/workspace?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/workspace");
}
