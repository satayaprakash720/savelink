import { getSessionUser } from "@/lib/auth-server";
import { AppError } from "@/lib/errors";
import type { PublicUser } from "@/lib/types";

export async function requireApiUser(): Promise<PublicUser> {
  const user = await getSessionUser();
  if (!user) throw new AppError("You need to log in to do that.", 401);
  return user;
}

export async function readJsonBody(request: Request): Promise<unknown> {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > 1_000_000) {
    throw new AppError("That request is too large.", 413);
  }
  try {
    return await request.json();
  } catch {
    throw new AppError("Invalid request body.", 400);
  }
}
