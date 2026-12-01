import Link from "next/link";
import { auth, isCognitoConfigured } from "@/auth";
import { AcceptInvitationForm } from "./accept-form";

export const dynamic = "force-dynamic";

export default async function AcceptInvitationPage({ searchParams }) {
  const session = await auth();
  const params = await searchParams;
  return <main className="min-h-screen bg-bg px-5 py-12 text-ink"><section className="mx-auto max-w-xl rounded-lg border border-hairline bg-surface p-6 sm:p-8">
    <Link href="/workspace" className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">JurisAI</Link>
    <h1 className="mt-5 font-serif text-3xl">Accept workspace invitation</h1>
    <p className="mt-3 text-sm leading-6 text-muted">{session?.user ? `You are signed in as ${session.user.email ?? "your account"}. Acceptance requires this account to have the same verified email address the workspace owner invited.` : "Open this invite link in your browser. We will keep the invite token in this browser while you sign in, then return you here to accept it."}</p>
    {params?.error && <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{params.error}</p>}
    {!isCognitoConfigured() ? <p className="mt-5 text-sm text-muted">Sign-in is not configured yet, so invitations cannot be accepted in this environment.</p> : <>
      {!session?.user && <Link href="/login?returnTo=%2Fworkspace%2Finvitations%2Faccept" className="mt-5 inline-block rounded-md bg-accent px-4 py-2.5 text-sm font-semibold text-white">Sign in to continue</Link>}
      <AcceptInvitationForm signedIn={Boolean(session?.user)} />
    </>}
  </section></main>;
}
