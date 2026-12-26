import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Unauthenticated liveness probe for uptime monitors (UptimeRobot) and the
 * deployment smoke test. It does not touch the database, so it answers as soon
 * as the Node process is serving requests.
 */
export function GET(): NextResponse {
  return NextResponse.json(
    { ok: true, service: "savelink" },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
