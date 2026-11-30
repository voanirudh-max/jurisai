import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ANNEX_XI_OBLIGATIONS, resolveObligationTransition, summarizeObligationBlockers } from "./annex-xi-obligations.js";
import { WorkspaceAccessError } from "./review-policy.js";

describe("Annex XI obligation workboard policy", () => {
  it("defines structured Annex XI work items across documentation areas", () => {
    assert.ok(ANNEX_XI_OBLIGATIONS.length >= 8);
    assert.ok(ANNEX_XI_OBLIGATIONS.some((item) => item.key === "training_validation_data" && item.section === "Annex XI Section 1 point 2(c)"));
    assert.ok(ANNEX_XI_OBLIGATIONS.some((item) => item.key === "energy_consumption"));
  });

  it("allows valid preparation and review transitions by role", () => {
    assert.equal(resolveObligationTransition({ role: "editor", fromStatus: "missing", toStatus: "in_progress" }), "in_progress");
    assert.equal(resolveObligationTransition({ role: "editor", fromStatus: "in_progress", toStatus: "ready_for_review" }), "ready_for_review");
    assert.equal(resolveObligationTransition({ role: "reviewer", fromStatus: "ready_for_review", toStatus: "approved" }), "approved");
    assert.equal(resolveObligationTransition({ role: "owner", fromStatus: "approved", toStatus: "in_progress" }), "in_progress");
  });

  it("blocks unauthorized roles and invalid transitions", () => {
    assert.throws(() => resolveObligationTransition({ role: "viewer", fromStatus: "missing", toStatus: "in_progress" }), (error) => error instanceof WorkspaceAccessError && error.statusCode === 403);
    assert.throws(() => resolveObligationTransition({ role: "editor", fromStatus: "ready_for_review", toStatus: "approved" }), (error) => error instanceof WorkspaceAccessError && error.statusCode === 403);
    assert.throws(() => resolveObligationTransition({ role: "editor", fromStatus: "missing", toStatus: "approved" }), (error) => error instanceof WorkspaceAccessError && error.statusCode === 409);
  });

  it("reports missing claims, missing evidence, unreviewed evidence, and conflicts", () => {
    assert.deepEqual(summarizeObligationBlockers([], []), ["claims_missing"]);
    assert.deepEqual(summarizeObligationBlockers(["claim-1"], []), ["evidence_missing"]);
    assert.deepEqual(summarizeObligationBlockers(["claim-1"], [{ claimId: "claim-1", reviewStatus: "unreviewed" }]), ["evidence_unreviewed"]);
    assert.deepEqual(summarizeObligationBlockers(["claim-1"], [{ claimId: "claim-1", reviewStatus: "conflicting" }]), ["evidence_conflicting"]);
    assert.deepEqual(summarizeObligationBlockers(["claim-1"], [{ claimId: "claim-1", reviewStatus: "reviewed" }]), []);
  });
});
