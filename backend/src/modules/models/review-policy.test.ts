import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  resolveReviewTransition,
  resolveReviewTaskTransition,
  WorkspaceAccessError,
} from "./review-policy.js";

const base = {
  actorSubject: "reviewer-1",
  authorSubject: "author-1",
};

describe("document review API permissions", () => {
  it("allows owners and editors to submit drafts", () => {
    for (const role of ["owner", "editor"] as const) {
      assert.equal(
        resolveReviewTransition({
          ...base,
          role,
          action: "submit_for_review",
          currentStatus: "draft",
        }),
        "in_review",
      );
    }
  });

  it("blocks reviewers and viewers from submitting drafts", () => {
    for (const role of ["reviewer", "viewer"] as const) {
      assert.throws(
        () =>
          resolveReviewTransition({
            ...base,
            role,
            action: "submit_for_review",
            currentStatus: "draft",
          }),
        (error) =>
          error instanceof WorkspaceAccessError &&
          error.statusCode === 403 &&
          error.message === "insufficient_role",
      );
    }
  });

  it("allows owners and editors to resubmit after changes are requested and rejects unauthorized roles or invalid states", () => {
    for (const role of ["owner", "editor"] as const) {
      assert.equal(
        resolveReviewTransition({
          ...base,
          role,
          action: "submit_for_review",
          currentStatus: "changes_requested",
        }),
        "in_review",
      );
    }

    for (const role of ["reviewer", "viewer"] as const) {
      assert.throws(
        () =>
          resolveReviewTransition({
            ...base,
            role,
            action: "submit_for_review",
            currentStatus: "changes_requested",
          }),
        (error) =>
          error instanceof WorkspaceAccessError &&
          error.statusCode === 403 &&
          error.message === "insufficient_role",
      );
    }

    for (const currentStatus of ["in_review", "approved", "superseded"] as const) {
      assert.throws(
        () =>
          resolveReviewTransition({
            ...base,
            role: "editor",
            action: "submit_for_review",
            currentStatus,
          }),
        (error) =>
          error instanceof WorkspaceAccessError &&
          error.statusCode === 409 &&
          error.message === "invalid_document_transition",
      );
    }
  });

  it("allows reviewers and owners to request changes", () => {
    for (const role of ["reviewer", "owner"] as const) {
      assert.equal(
        resolveReviewTransition({
          ...base,
          role,
          action: "request_changes",
          currentStatus: "in_review",
        }),
        "changes_requested",
      );
    }
  });

  it("blocks editors and viewers from reviewing", () => {
    for (const role of ["editor", "viewer"] as const) {
      assert.throws(
        () =>
          resolveReviewTransition({
            ...base,
            role,
            action: "approve",
            currentStatus: "in_review",
          }),
        (error) =>
          error instanceof WorkspaceAccessError &&
          error.statusCode === 403 &&
          error.message === "reviewer_role_required",
      );
    }
  });

  it("allows a reviewer to approve another author's in-review version", () => {
    assert.equal(
      resolveReviewTransition({
        ...base,
        role: "reviewer",
        action: "approve",
        currentStatus: "in_review",
      }),
      "approved",
    );
  });

  it("blocks authors from approving their own version", () => {
    assert.throws(
      () =>
        resolveReviewTransition({
          role: "reviewer",
          action: "approve",
          currentStatus: "in_review",
          actorSubject: "author-1",
          authorSubject: "author-1",
        }),
      (error) =>
        error instanceof WorkspaceAccessError &&
        error.statusCode === 403 &&
        error.message === "self_review_not_allowed",
    );
  });

  it("rejects transitions from the wrong document state", () => {
    assert.throws(
      () =>
        resolveReviewTransition({
          ...base,
          role: "reviewer",
          action: "approve",
          currentStatus: "draft",
        }),
      (error) =>
        error instanceof WorkspaceAccessError &&
        error.statusCode === 409 &&
        error.message === "invalid_document_transition",
    );
  });
});

describe("review task transition permissions", () => {
  const assignee = { actorSubject: "reviewer-1", assigneeSubject: "reviewer-1" };
  it("allows assigned reviewers to progress and sign off a task", () => {
    assert.equal(resolveReviewTaskTransition({ ...assignee, role: "reviewer", fromStatus: "pending", toStatus: "in_review" }), "in_review");
    assert.equal(resolveReviewTaskTransition({ ...assignee, role: "reviewer", fromStatus: "in_review", toStatus: "signed_off" }), "signed_off");
  });
  it("blocks unassigned users, editors signing off, and invalid transitions", () => {
    assert.throws(() => resolveReviewTaskTransition({ role: "viewer", actorSubject: "viewer", assigneeSubject: "reviewer-1", fromStatus: "pending", toStatus: "in_review" }), /review_task_assignee_required/);
    assert.throws(() => resolveReviewTaskTransition({ role: "editor", actorSubject: "editor", assigneeSubject: "reviewer-1", fromStatus: "in_review", toStatus: "signed_off" }), /reviewer_signoff_required/);
    assert.throws(() => resolveReviewTaskTransition({ ...assignee, role: "reviewer", fromStatus: "pending", toStatus: "signed_off" }), /invalid_review_task_transition/);
  });
});
