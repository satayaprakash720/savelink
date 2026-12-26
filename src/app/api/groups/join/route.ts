import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, readJsonBody } from "@/lib/api";
import { errorResponse } from "@/lib/errors";
import { joinGroupByCode } from "@/lib/groups";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const joinSchema = z.object({
  code: z.string().trim().min(1, "Enter an invite code.").max(40, "That invite code is too long."),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const input = joinSchema.parse(await readJsonBody(request));
    const result = joinGroupByCode(user.id, input.code);
    return NextResponse.json(result, { status: result.alreadyMember ? 200 : 201 });
  } catch (error) {
    return errorResponse(error);
  }
}
