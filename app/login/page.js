import Link from "next/link";
import { redirect } from "next/navigation";
import { auth, isCognitoConfigured, signIn } from "@/auth";

const signInAction = async (formData) => {
  "use server";
  const requestedReturnTo = String(formData.get("returnTo") ?? "");
  const redirectTo = requestedReturnTo === "/workspace/invitations/accept" ? requestedReturnTo : "/workspace";
  await signIn("cognito", { redirectTo });
};

export default async function LoginPage({ searchParams }) {
  const params = await searchParams;
  const returnTo = params?.returnTo === "/workspace/invitations/accept" ? params.returnTo : "/workspace";
  const configured = isCognitoConfigured();
  if (configured) {
    const session = await auth();
    if (session?.user) redirect(returnTo);
  }

  return (
    <main className="min-h-screen bg-bg px-5 py-12 text-ink sm:px-8">
      <div className="mx-auto max-w-3xl">
        <Link href="/" className="text-xs font-semibold uppercase tracking-[0.12em] text-accent">JurisAI</Link>
        <p className="mt-12 text-xs font-medium uppercase tracking-[0.12em] text-dim">Secure workspace · Early access</p>
        <h1 className="font-serif mt-3 text-4xl font-medium tracking-tight sm:text-5xl">Your team’s compliance workspace.</h1>
        <p className="mt-4 max-w-xl text-sm leading-6 text-muted">Sign in or create an account to manage your organization’s AI compliance records.</p>

        {configured ? (
          <form action={signInAction} className="mt-8 max-w-md rounded-lg border border-hairline bg-surface p-5 sm:p-7">
            <input type="hidden" name="returnTo" value={returnTo} />
            <h2 className="font-serif text-xl">Continue securely</h2>
            <p className="mt-2 text-sm leading-6 text-muted">You’ll continue to the secure sign-in page.</p>
            <button className="mt-6 w-full rounded-md bg-accent px-4 py-3 text-sm font-semibold text-white" type="submit">Continue to sign in</button>
          </form>
        ) : (
          <section className="mt-8 max-w-xl rounded-lg border border-hairline bg-surface p-5 sm:p-7">
            <h2 className="font-serif text-xl">Sign-in setup is not finished</h2>
            <p className="mt-2 text-sm leading-6 text-muted">JurisAI is prepared to use Cognito sign-in, but its user pool and app client have not been configured in this environment. No account is created until those settings are in place.</p>
          </section>
        )}

        {params?.error && <p role="alert" className="mt-5 max-w-xl rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{params.error}</p>}
        {params?.message && <p role="status" className="mt-5 max-w-xl rounded-md border border-hairline bg-surface p-3 text-sm text-muted">{params.message}</p>}
        <Link href="/" className="mt-8 inline-block text-sm text-muted">← Back to JurisAI</Link>
      </div>
    </main>
  );
}
