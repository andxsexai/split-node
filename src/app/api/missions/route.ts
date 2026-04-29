import { NextResponse } from "next/server";

import { createMission, getProviderName, listMissions } from "@/lib/data-source";
import { touchRateLimit } from "@/lib/mock-store";
import { DEFAULT_RADIUS_METERS, MISSION_RATE_LIMIT_MS } from "@/lib/shared";
import type { MissionPayload } from "@/types/split-node";

export const dynamic = "force-dynamic";

function asNonEmptyString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const latitude = Number(url.searchParams.get("lat"));
  const longitude = Number(url.searchParams.get("lng"));
  const radiusMeters = Number(
    url.searchParams.get("radiusMeters") ?? DEFAULT_RADIUS_METERS * 2,
  );

  const missions = await listMissions({
    latitude: Number.isFinite(latitude) ? latitude : undefined,
    longitude: Number.isFinite(longitude) ? longitude : undefined,
    radiusMeters,
  });

  return NextResponse.json({ source: getProviderName(), missions });
}

export async function POST(request: Request) {
  const body = (await request.json()) as Partial<MissionPayload>;
  const creatorTgId = Number(body.creatorTgId);
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  const title = asNonEmptyString(body.title);
  const destination = asNonEmptyString(body.destination);
  const creatorName = asNonEmptyString(body.creatorName);
  const budgetPerSeat = Math.max(0, Number(body.budgetPerSeat));
  const seatsNeeded = Math.min(6, Math.max(1, Number(body.seatsNeeded)));

  if (
    !Number.isFinite(creatorTgId) ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !creatorName ||
    !destination ||
    !title
  ) {
    return NextResponse.json(
      { error: "Mission requires creator, location, title, and destination." },
      { status: 400 },
    );
  }

  const rateLimitLeft = touchRateLimit(`mission:${creatorTgId}`, MISSION_RATE_LIMIT_MS);
  if (rateLimitLeft > 0) {
    return NextResponse.json(
      {
        error: "Too many mission posts. Wait a few seconds.",
        retryAfterMs: rateLimitLeft,
      },
      { status: 429 },
    );
  }

  const mission = await createMission({
    creatorTgId,
    creatorName,
    creatorUsername: asNonEmptyString(body.creatorUsername) || undefined,
    creatorPhotoUrl: asNonEmptyString(body.creatorPhotoUrl) || undefined,
    title,
    destination,
    budgetPerSeat: Number.isFinite(budgetPerSeat) ? budgetPerSeat : 0,
    seatsNeeded: Number.isFinite(seatsNeeded) ? seatsNeeded : 1,
    routeCode: asNonEmptyString(body.routeCode) || undefined,
    latitude,
    longitude,
  });

  return NextResponse.json({ source: getProviderName(), mission });
}
