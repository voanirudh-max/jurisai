"use client";

import { useActionState } from "react";
import { createInvitationAction } from "./actions";

const initialState = {};

export function InvitationForm({ organizationId }) {
  const createForWorkspace = createInvitationAction.bind(null, organizationId);
  const [state, action, pending] = useActionState(createForWorkspace, initialState);
  return (
    <div className="mt-4 rounded-md border border-hairline bg-white p-4">
      <form action={action} className="grid gap-3 sm:grid-cols-[1fr_10rem_auto]">
        <label className="sr-only" htmlFor={`invite-email-${organizationId}`}>Invitee email</label>
        <input id={`invite-email-${organizationId}`} name="email" type="email" required maxLength={320} placeholder="teammate@company.com" className="rounded-md border border-hairline px-3 py-2 text-sm" />
        <label className="sr-only" htmlFor={`invite-role-${organizationId}`}>Workspace role</label>
        <select id={`invite-role-${organizationId}`} name="role" className="rounded-md border border-hairline bg-white px-3 py-2 text-sm" defaultValue="reviewer">
          <option value="reviewer">Reviewer</option><option value="editor">Editor</option><option value="viewer">Viewer</option>
        </select>
        <button disabled={pending} className="rounded-md bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{pending ? "Creating…" : "Create invite"}</button>
      </form>
      {state?.error && <p role="alert" className="mt-3 text-sm text-red-700">{state.error}</p>}
      {state?.inviteUrl && <div className="mt-4 rounded-md bg-accent-tint p-3 text-sm">
        <p className="font-medium">Invite created for {state.email} ({state.role}). Share this link within 7 days:</p>
        <a href={state.inviteUrl} className="mt-2 block break-all text-accent underline" rel="noreferrer">{state.inviteUrl}</a>
        <p className="mt-2 text-xs text-muted">The recipient must sign in with this verified email. The token is shown only once.</p>
      </div>}
    </div>
  );
}
