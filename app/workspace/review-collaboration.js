import { reviewCollaborationAction, reviewCommentResolutionAction, reviewTaskStatusAction } from "./actions.js";
import { getAssignableWorkspaceMembers } from "./review-collaboration-data.js";

const TARGET_TYPES = ["obligation", "claim", "draft_section"];

export default function ReviewCollaboration({ organizationId, modelId, versionId, documentId, collaboration, members = [], role }) {
  const canAssign = ["owner", "editor"].includes(role);
  const canReview = ["owner", "reviewer"].includes(role);
  const tasks = collaboration?.tasks ?? [];
  const comments = collaboration?.comments ?? [];
  const requirements = (collaboration?.requirements ?? []).filter((item) => item.requiredCount > 0);
  const assignableMembers = getAssignableWorkspaceMembers(members);
  return <section className="mt-4 rounded-md border border-hairline bg-surface p-3 text-xs text-muted" aria-label="Multi-reviewer sign-off and collaboration">
    <h4 className="font-semibold text-ink">Reviewer tasks & sign-off</h4>
    <p className="mt-1">{tasks.filter((item) => item.status === "signed_off").length}/{tasks.length} tasks signed off · {requirements.filter((item) => item.signoffs.length >= item.requiredCount).length}/{requirements.length} required sign-off roles complete</p>
    {tasks.length > 0 && <ul className="mt-2 space-y-2">{tasks.map((task) => <li key={task.id} className="rounded bg-bg p-2">
      <span className="font-medium text-ink">{task.targetType}: {task.targetId}</span> · assigned to {task.assigneeSubject} · {task.status}{task.dueOn ? ` · due ${task.dueOn}` : ""}
      {role === "owner" || role === "editor" || task.assigneeSubject === collaboration.currentSubject ? <form action={reviewTaskStatusAction.bind(null, organizationId, modelId, versionId, task.id)} className="mt-1 flex gap-2"><select name="status" defaultValue={task.status} className="rounded border border-hairline bg-surface px-2 py-1">{["pending", "in_review", "changes_requested", "signed_off"].map((status) => <option key={status}>{status}</option>)}</select><button className="underline">Update task</button></form> : null}
    </li>)}</ul>}
    {canAssign && <form action={reviewCollaborationAction.bind(null, organizationId, modelId, versionId, documentId, "task")} className="mt-3 grid gap-2 sm:grid-cols-2">
      <label>Item type<select name="targetType" className="mt-1 block w-full rounded border border-hairline bg-bg p-1">{TARGET_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
      <label>Item ID<input name="targetId" required maxLength={120} className="mt-1 block w-full rounded border border-hairline bg-bg p-1" placeholder="Obligation, claim, or section ID" /></label>
      <label>Assign to<select name="assigneeSubject" required disabled={!assignableMembers.length} className="mt-1 block w-full rounded border border-hairline bg-bg p-1">{assignableMembers.length ? assignableMembers.map((member) => <option key={member.subject} value={member.subject}>{member.subject} · {member.role}</option>) : <option value="">No workspace members available</option>}</select></label>
      <label>Due date<input name="dueOn" type="date" className="mt-1 block w-full rounded border border-hairline bg-bg p-1" /></label>
      <button className="w-fit rounded border border-hairline px-2 py-1">Assign review task</button>
    </form>}
    {canReview && <div className="mt-3 grid gap-3 sm:grid-cols-2">
      {role === "owner" && <form action={reviewCollaborationAction.bind(null, organizationId, modelId, versionId, documentId, "requirements")} className="rounded bg-bg p-2"><p className="font-medium text-ink">Configure required role</p><div className="mt-2 flex gap-2"><input name="roleKey" required pattern="[a-z][a-z0-9_-]{0,79}" placeholder="legal / technical" className="min-w-0 rounded border border-hairline bg-surface p-1" /><input name="requiredCount" type="number" min="1" max="20" defaultValue="1" className="w-16 rounded border border-hairline bg-surface p-1" /><button className="underline">Save</button></div><p className="mt-1 text-[10px]">Configuration is owner-only.</p></form>}
      {requirements.map((item) => <div key={item.id} className="rounded bg-bg p-2"><p className="font-medium text-ink">{item.roleKey}: {item.signoffs.length}/{item.requiredCount}</p>{item.signoffs.map((signoff) => <p key={signoff.id} className="mt-1">Signed by {signoff.actorSubject} · {new Date(signoff.signedAt).toLocaleString()} · {signoff.rationale}</p>)}{!item.signoffs.some((signoff) => signoff.actorSubject === collaboration.currentSubject) && <form action={reviewCollaborationAction.bind(null, organizationId, modelId, versionId, documentId, "signoff")} className="mt-2 space-y-1"><input type="hidden" name="roleKey" value={item.roleKey} /><textarea name="rationale" required maxLength={2000} rows={2} placeholder="Sign-off rationale" className="w-full rounded border border-hairline bg-surface p-1" /><button className="underline">Record {item.roleKey} sign-off</button></form>}</div>)}
    </div>}
    <div className="mt-3 border-t border-hairline pt-3"><h5 className="font-medium text-ink">Anchored review comments</h5>
      {comments.map((comment) => <div key={comment.id} className={`mt-2 rounded p-2 ${comment.parentCommentId ? "ml-4 bg-surface" : "bg-bg"}`}><p>{comment.targetType} · {comment.targetId} {comment.blocking && <strong className="text-red-700"> · blocking</strong>} · {comment.resolutionStatus}</p><p className="mt-1 whitespace-pre-wrap text-ink">{comment.body}</p><p className="mt-1 text-[10px]">{comment.createdBySubject} · {new Date(comment.createdAt).toLocaleString()}</p>
        {canReview && comment.blocking && <form action={reviewCommentResolutionAction.bind(null, organizationId, modelId, versionId, comment.id, comment.resolutionStatus !== "resolved")}><button className="mt-1 underline">{comment.resolutionStatus === "resolved" ? "Reopen blocker" : "Resolve blocker"}</button></form>}
        {canReview && !comment.parentCommentId && <form action={reviewCollaborationAction.bind(null, organizationId, modelId, versionId, documentId, "comment")} className="mt-2 flex gap-2"><input type="hidden" name="targetType" value={comment.targetType} /><input type="hidden" name="targetId" value={comment.targetId} /><input type="hidden" name="parentCommentId" value={comment.id} /><input name="body" required maxLength={2000} className="min-w-0 flex-1 rounded border border-hairline bg-surface p-1" placeholder="Reply in thread" /><button className="underline">Reply</button></form>}
      </div>)}
      {role !== "viewer" && <form action={reviewCollaborationAction.bind(null, organizationId, modelId, versionId, documentId, "comment")} className="mt-2 grid gap-2 sm:grid-cols-2"><select name="targetType" className="rounded border border-hairline bg-bg p-1">{TARGET_TYPES.map((type) => <option key={type}>{type}</option>)}</select><input name="targetId" required maxLength={120} placeholder="Anchor item ID" className="rounded border border-hairline bg-bg p-1" /><textarea name="body" required maxLength={2000} rows={2} placeholder="Review note or requested change" className="sm:col-span-2 rounded border border-hairline bg-bg p-2" /><label className="flex items-center gap-2"><input name="blocking" type="checkbox" />Blocks approval until resolved</label><button className="w-fit rounded border border-hairline px-2 py-1">Add comment</button></form>}
    </div>
  </section>;
}
