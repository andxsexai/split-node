import { NextResponse } from "next/server";

import { getProviderName, upsertTravelNode } from "@/lib/data-source";
import { touchRateLimit } from "@/lib/mock-store";
import { CHECKIN_RATE_LIMIT_MS } from "@/lib/shared";
import type { CheckInPayload } from "@/types/split-node";

export const dynamic = "force-dynamic";

function asNonEmptyString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function POST(request: Request) {
  const body = (await request.json()) as Partial<CheckInPayload>;
  const tgId = Number(body.tgId);
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  const firstName = asNonEmptyString(body.firstName);
  const routeCode = asNonEmptyString(body.routeCode);
  const destination = asNonEmptyString(body.destination);
  const status = asNonEmptyString(body.status);

  if (!Number.isFinite(tgId) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return NextResponse.json(
      { error: "tgId, latitude and longitude are required." },
      { status: 400 },
    );
  }

  if (!firstName || (!routeCode && !destination) || !status) {
    return NextResponse.json(
      { error: "firstName, status and either routeCode or destination are required." },
      { status: 400 },
    );
  }

  const rateLimitLeft = touchRateLimit(`checkin:${tgId}`, CHECKIN_RATE_LIMIT_MS);
  if (rateLimitLeft > 0) {
    return NextResponse.json(
      {
        error: "Too many updates. Wait a few seconds before updating again.",
        retryAfterMs: rateLimitLeft,
      },
      { status: 429 },
    );
  }

  const node = await upsertTravelNode({
    tgId,
    firstName,
    username: asNonEmptyString(body.username) || undefined,
    photoUrl: asNonEmptyString(body.photoUrl) || undefined,
    routeCode,
    destination,
    status,
    latitude,
    longitude,
  });

  return NextResponse.json({ source: getProviderName(), node });
}
