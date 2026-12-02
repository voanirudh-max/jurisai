const WORKSPACE_ROLES = new Set(["owner", "editor", "reviewer", "viewer"]);

export function getAssignableWorkspaceMembers(members = []) {
  return members
    .filter((member) => typeof member?.subject === "string" && member.subject.length > 0 && WORKSPACE_ROLES.has(member.role))
    .sort((left, right) => left.role.localeCompare(right.role) || left.subject.localeCompare(right.subject));
}
