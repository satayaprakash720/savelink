import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getUserBySessionToken, sessionCookieName } from "@/lib/auth";
import type { PublicUser } from "@/lib/types";

export async function getSessionUser(): Promise<PublicUser | null> {
  const store = await cookies();
  const token = store.get(sessionCookieName)?.value;
  return getUserBySessionToken(token);
}

export async function requirePageUser(): Promise<PublicUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return user;
}
