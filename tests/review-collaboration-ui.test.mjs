import assert from "node:assert/strict";
import test from "node:test";
import { getAssignableWorkspaceMembers } from "../app/workspace/review-collaboration-data.js";

test("review task assignee options include all valid workspace roles and omit malformed entries", () => {
  const members = getAssignableWorkspaceMembers([
    { subject: "reviewer-1", role: "reviewer" },
    { subject: "owner-1", role: "owner" },
    { subject: "editor-1", role: "editor" },
    { subject: "viewer-1", role: "viewer" },
    { subject: "outsider", role: "administrator" },
    { subject: "", role: "editor" },
  ]);
  assert.deepEqual(members.map(({ subject, role }) => ({ subject, role })), [
    { subject: "editor-1", role: "editor" },
    { subject: "owner-1", role: "owner" },
    { subject: "reviewer-1", role: "reviewer" },
    { subject: "viewer-1", role: "viewer" },
  ]);
});
