import { NextResponse } from "next/server";

import { getProviderName } from "@/lib/data-source";

export const dynamic = "force-dynamic";

/** Lightweight probe for dashboards; shows whether Supabase vars are wired on the server. */
export async function GET() {
  return NextResponse.json({
    ok: true,
    provider: getProviderName(),
    time: new Date().toISOString(),
  });
}
