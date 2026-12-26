import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, readJsonBody } from "@/lib/api";
import { updateUsername } from "@/lib/auth";
import { errorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateUsernameSchema = z.object({
  username: z.string({ error: "Enter the username you want." }).min(1, "Enter the username you want."),
});

export async function PATCH(request: Request) {
  try {
    const user = await requireApiUser();
    const input = updateUsernameSchema.parse(await readJsonBody(request));
    const updated = updateUsername(user.id, input.username);
    return NextResponse.json({ user: updated });
  } catch (error) {
    return errorResponse(error);
  }
}
