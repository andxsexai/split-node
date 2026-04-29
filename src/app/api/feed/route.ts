import { NextResponse } from "next/server";

import {
  getProviderName,
  listMissions,
  listNearbyNodes,
  listRoomMembers,
} from "@/lib/data-source";
import { DEFAULT_RADIUS_METERS, normalizeRouteCode } from "@/lib/shared";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const latitude = Number(url.searchParams.get("lat"));
  const longitude = Number(url.searchParams.get("lng"));
  const viewerTgId = Number(url.searchParams.get("tgId"));
  const radiusMeters = Number(
    url.searchParams.get("radiusMeters") ?? DEFAULT_RADIUS_METERS,
  );
  const roomId = normalizeRouteCode(url.searchParams.get("routeCode") ?? "");

  const [nodes, missions, roomMembers] = await Promise.all([
    Number.isFinite(latitude) && Number.isFinite(longitude)
      ? listNearbyNodes({
          latitude,
          longitude,
          viewerTgId: Number.isFinite(viewerTgId) ? viewerTgId : undefined,
          radiusMeters,
        })
      : Promise.resolve([]),
    listMissions({
      latitude: Number.isFinite(latitude) ? latitude : undefined,
      longitude: Number.isFinite(longitude) ? longitude : undefined,
      radiusMeters: radiusMeters * 2,
    }),
    roomId
      ? listRoomMembers({
          roomId,
          viewerTgId: Number.isFinite(viewerTgId) ? viewerTgId : undefined,
        })
      : Promise.resolve([]),
  ]);

  return NextResponse.json({
    source: getProviderName(),
    nodes,
    missions,
    roomMembers,
    roomId,
    serverTime: new Date().toISOString(),
  });
}
