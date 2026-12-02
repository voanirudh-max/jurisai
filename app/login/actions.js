"use server";

import { redirect } from "next/navigation";
import { isAuthConfigured, isLocalDevAuthEnabled, signOut, signIn } from "@/auth";

export async function signOutAction() {
  if (!isAuthConfigured()) redirect("/login");
  await signOut({ redirectTo: "/" });
}

export async function switchLocalPersonaAction(formData) {
  if (!isLocalDevAuthEnabled()) redirect("/workspace");
  const role = String(formData.get("persona") ?? formData.get("role") ?? "");
  if (!["owner", "editor", "reviewer", "viewer", "counsel"].includes(role)) redirect("/workspace?error=Invalid%20local%20persona.");
  await signIn("local-dev", { role, redirectTo: "/workspace" });
}
