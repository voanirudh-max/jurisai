export type WorkspaceRole = "owner" | "editor" | "reviewer" | "viewer";
export type ReviewAction = "submit_for_review" | "request_changes" | "approve";
export type ReviewStatus =
  "draft" | "in_review" | "changes_requested" | "approved" | "superseded";
export type ReviewTaskStatus = "pending" | "in_review" | "changes_requested" | "signed_off";

export class WorkspaceAccessError extends Error {
  constructor(
    public readonly statusCode: 400 | 403 | 404 | 409 | 503,
    message: string,
  ) {
    super(message);
    this.name = "WorkspaceAccessError";
  }
}

export function resolveReviewTransition(input: {
  role: WorkspaceRole;
  action: ReviewAction;
  currentStatus: ReviewStatus;
  actorSubject: string;
  authorSubject: string;
}): "in_review" | "changes_requested" | "approved" {
  const canSubmit = input.role === "owner" || input.role === "editor";
  const canReview = input.role === "owner" || input.role === "reviewer";

  if (input.action === "submit_for_review" && !canSubmit) {
    throw new WorkspaceAccessError(403, "insufficient_role");
  }
  if (input.action !== "submit_for_review" && !canReview) {
    throw new WorkspaceAccessError(403, "reviewer_role_required");
  }

  if (
    input.action === "submit_for_review" &&
    (input.currentStatus === "draft" || input.currentStatus === "changes_requested")
  ) {
    return "in_review";
  }
  if (
    input.action === "request_changes" &&
    input.currentStatus === "in_review"
  ) {
    return "changes_requested";
  }
  if (input.action === "approve" && input.currentStatus === "in_review") {
    if (input.actorSubject === input.authorSubject) {
      throw new WorkspaceAccessError(403, "self_review_not_allowed");
    }
    return "approved";
  }

  throw new WorkspaceAccessError(409, "invalid_document_transition");
}

export function resolveReviewTaskTransition(input: {
  role: WorkspaceRole;
  actorSubject: string;
  assigneeSubject: string;
  fromStatus: ReviewTaskStatus;
  toStatus: ReviewTaskStatus;
}): ReviewTaskStatus {
  if (input.fromStatus === input.toStatus) return input.toStatus;
  const isAssignee = input.actorSubject === input.assigneeSubject;
  const canManage = input.role === "owner" || input.role === "editor";
  if (!canManage && !isAssignee) throw new WorkspaceAccessError(403, "review_task_assignee_required");
  if (input.toStatus === "signed_off" && (!isAssignee || (input.role !== "reviewer" && input.role !== "owner"))) {
    throw new WorkspaceAccessError(403, "reviewer_signoff_required");
  }
  const allowed: Record<ReviewTaskStatus, ReviewTaskStatus[]> = {
    pending: ["in_review"],
    in_review: ["pending", "changes_requested", "signed_off"],
    changes_requested: ["pending", "in_review"],
    signed_off: [],
  };
  if (!allowed[input.fromStatus].includes(input.toStatus) && !(input.fromStatus === "signed_off" && input.toStatus === "pending" && input.role === "owner")) {
    throw new WorkspaceAccessError(409, "invalid_review_task_transition");
  }
  return input.toStatus;
}
