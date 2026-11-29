"use server";

import { redirect } from "next/navigation";
import { isCognitoConfigured, signOut } from "@/auth";

export async function signOutAction() {
  if (!isCognitoConfigured()) redirect("/login");
  await signOut({ redirectTo: "/" });
}
