"use client";

import { useEffect, useSyncExternalStore } from "react";
import { acceptInvitationAction } from "../../actions";

function subscribeToInvitationToken(onChange) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function getInvitationToken() {
  const match = window.location.hash.match(/(?:^#|&)token=([^&]+)/);
  if (match) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return "";
    }
  }
  return window.sessionStorage.getItem("jurisai-invitation-token") ?? "";
}

export function AcceptInvitationForm({ signedIn }) {
  const token = useSyncExternalStore(subscribeToInvitationToken, getInvitationToken, () => "");
  useEffect(() => {
    if (token) window.sessionStorage.setItem("jurisai-invitation-token", token);
  }, [token]);
  return <form action={acceptInvitationAction} className="mt-6">
    <label htmlFor="invite-token" className="block text-sm font-medium">Invitation token</label>
    <input id="invite-token" name="token" required minLength={40} maxLength={100} key={token} defaultValue={token} className="mt-2 w-full rounded-md border border-hairline bg-white px-3 py-2.5 text-sm" placeholder="Token is filled from your invite link" />
    {signedIn && <button className="mt-4 rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-white">Accept invitation</button>}
  </form>;
}
