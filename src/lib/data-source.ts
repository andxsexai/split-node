import "server-only";

import { distanceMeters } from "@/lib/geo";
import { cleanupStore, getStore } from "@/lib/mock-store";
import {
  ACTIVE_WINDOW_MS,
  DEFAULT_RADIUS_METERS,
  futureIso,
  normalizeRouteCode,
} from "@/lib/shared";
import type {
  CheckInPayload,
  DataSource,
  MessagePayload,
  MissionPayload,
  RoomMessage,
  TaxiMission,
  TravelNode,
} from "@/types/split-node";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

function hasSupabase(): boolean {
  return Boolean(supabaseUrl && supabaseAnonKey);
}

export function getProviderName(): DataSource {
  return hasSupabase() ? "supabase" : "mock";
}

function buildPath(
  resource: string,
  params: Record<string, string | number | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `${resource}?${query}` : resource;
}

async function supabaseFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Supabase environment is not configured.");
  }

  const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${supabaseAnonKey}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    throw new Error(`Supabase ${response.status}: ${await response.text()}`);
  }

  if (response.status === 204) {
    return null as T;
  }

  return (await response.json()) as T;
}

function mapNodeRecord(record: Record<string, unknown>): TravelNode {
  return {
    id: String(record.id),
    tgId: Number(record.tg_id),
    firstName: String(record.first_name),
    username: record.username ? String(record.username) : undefined,
    photoUrl: record.photo_url ? String(record.photo_url) : undefined,
    routeCode: String(record.route_code ?? ""),
    destination: String(record.destination ?? ""),
    status: String(record.status ?? ""),
    latitude: Number(record.latitude),
    longitude: Number(record.longitude),
    createdAt: String(record.created_at),
    lastSeenAt: String(record.last_seen_at),
    expiresAt: String(record.expires_at),
  };
}

function mapMissionRecord(record: Record<string, unknown>): TaxiMission {
  return {
    id: String(record.id),
    creatorTgId: Number(record.creator_tg_id),
    creatorName: String(record.creator_name),
    creatorUsername: record.creator_username
      ? String(record.creator_username)
      : undefined,
    creatorPhotoUrl: record.creator_photo_url
      ? String(record.creator_photo_url)
      : undefined,
    title: String(record.title),
    destination: String(record.destination),
    budgetPerSeat: Number(record.budget_per_seat),
    seatsNeeded: Number(record.seats_needed),
    routeCode: record.route_code ? String(record.route_code) : undefined,
    latitude: Number(record.latitude),
    longitude: Number(record.longitude),
    createdAt: String(record.created_at),
    expiresAt: String(record.expires_at),
  };
}

function mapMessageRecord(record: Record<string, unknown>): RoomMessage {
  return {
    id: String(record.id),
    roomId: String(record.room_id),
    authorTgId: Number(record.author_tg_id),
    authorName: String(record.author_name),
    authorPhotoUrl: record.author_photo_url
      ? String(record.author_photo_url)
      : undefined,
    text: String(record.text),
    createdAt: String(record.created_at),
  };
}

export async function upsertTravelNode(payload: CheckInPayload): Promise<TravelNode> {
  const normalizedRoute = normalizeRouteCode(payload.routeCode);
  const now = new Date().toISOString();
  const expiresAt = futureIso(ACTIVE_WINDOW_MS);

  if (hasSupabase()) {
    const records = await supabaseFetch<Record<string, unknown>[]>(
      "travel_nodes?on_conflict=tg_id",
      {
        method: "POST",
        headers: {
          Prefer: "resolution=merge-duplicates,return=representation",
        },
        body: JSON.stringify([
          {
            tg_id: payload.tgId,
            first_name: payload.firstName.trim(),
            username: payload.username?.trim() || null,
            photo_url: payload.photoUrl?.trim() || null,
            route_code: normalizedRoute,
            destination: payload.destination.trim(),
            status: payload.status.trim(),
            latitude: payload.latitude,
            longitude: payload.longitude,
            last_seen_at: now,
            expires_at: expiresAt,
          },
        ]),
      },
    );
    return mapNodeRecord(records[0]);
  }

  cleanupStore();
  const store = getStore();
  const existing = store.nodes.find((item) => item.tgId === payload.tgId);

  if (existing) {
    existing.firstName = payload.firstName.trim();
    existing.username = payload.username?.trim() || undefined;
    existing.photoUrl = payload.photoUrl?.trim() || undefined;
    existing.routeCode = normalizedRoute;
    existing.destination = payload.destination.trim();
    existing.status = payload.status.trim();
    existing.latitude = payload.latitude;
    existing.longitude = payload.longitude;
    existing.lastSeenAt = now;
    existing.expiresAt = expiresAt;
    return existing;
  }

  const created: TravelNode = {
    id: crypto.randomUUID(),
    tgId: payload.tgId,
    firstName: payload.firstName.trim(),
    username: payload.username?.trim() || undefined,
    photoUrl: payload.photoUrl?.trim() || undefined,
    routeCode: normalizedRoute,
    destination: payload.destination.trim(),
    status: payload.status.trim(),
    latitude: payload.latitude,
    longitude: payload.longitude,
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
  };

  store.nodes.unshift(created);
  return created;
}

export async function listNearbyNodes(options: {
  latitude?: number;
  longitude?: number;
  viewerTgId?: number;
  radiusMeters?: number;
  limit?: number;
}): Promise<TravelNode[]> {
  const { latitude, longitude } = options;
  if (latitude === undefined || longitude === undefined) {
    return [];
  }

  const radiusMeters = options.radiusMeters ?? DEFAULT_RADIUS_METERS;
  const limit = options.limit ?? 24;

  if (hasSupabase()) {
    const records = await supabaseFetch<Record<string, unknown>[]>(
      buildPath("travel_nodes", {
        select: "*",
        expires_at: `gt.${new Date().toISOString()}`,
        order: "last_seen_at.desc",
        limit: 180,
      }),
    );

    return records
      .map(mapNodeRecord)
      .filter((item) => item.tgId !== options.viewerTgId)
      .map((item) => ({
        ...item,
        distanceMeters: distanceMeters(
          latitude,
          longitude,
          item.latitude,
          item.longitude,
        ),
      }))
      .filter((item) => (item.distanceMeters ?? 0) <= radiusMeters)
      .sort((left, right) => (left.distanceMeters ?? 0) - (right.distanceMeters ?? 0))
      .slice(0, limit);
  }

  cleanupStore();
  return getStore()
    .nodes.filter((item) => item.tgId !== options.viewerTgId)
    .map((item) => ({
      ...item,
      distanceMeters: distanceMeters(
        latitude,
        longitude,
        item.latitude,
        item.longitude,
      ),
    }))
    .filter((item) => (item.distanceMeters ?? 0) <= radiusMeters)
    .sort((left, right) => (left.distanceMeters ?? 0) - (right.distanceMeters ?? 0))
    .slice(0, limit);
}

export async function listRoomMembers(options: {
  roomId: string;
  viewerTgId?: number;
}): Promise<TravelNode[]> {
  if (!options.roomId) {
    return [];
  }

  if (hasSupabase()) {
    const records = await supabaseFetch<Record<string, unknown>[]>(
      buildPath("travel_nodes", {
        select: "*",
        route_code: `eq.${options.roomId}`,
        expires_at: `gt.${new Date().toISOString()}`,
        order: "last_seen_at.desc",
        limit: 40,
      }),
    );

    return records
      .map(mapNodeRecord)
      .filter((item) => item.tgId !== options.viewerTgId);
  }

  cleanupStore();
  return getStore()
    .nodes.filter(
      (item) =>
        item.routeCode === options.roomId && item.tgId !== options.viewerTgId,
    )
    .sort(
      (left, right) =>
        new Date(right.lastSeenAt).getTime() - new Date(left.lastSeenAt).getTime(),
    );
}

export async function createMission(payload: MissionPayload): Promise<TaxiMission> {
  const routeCode = payload.routeCode ? normalizeRouteCode(payload.routeCode) : "";
  const expiresAt = futureIso(ACTIVE_WINDOW_MS);

  if (hasSupabase()) {
    const records = await supabaseFetch<Record<string, unknown>[]>("taxi_missions", {
      method: "POST",
      headers: {
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        creator_tg_id: payload.creatorTgId,
        creator_name: payload.creatorName.trim(),
        creator_username: payload.creatorUsername?.trim() || null,
        creator_photo_url: payload.creatorPhotoUrl?.trim() || null,
        title: payload.title.trim(),
        destination: payload.destination.trim(),
        budget_per_seat: payload.budgetPerSeat,
        seats_needed: payload.seatsNeeded,
        route_code: routeCode || null,
        latitude: payload.latitude,
        longitude: payload.longitude,
        expires_at: expiresAt,
      }),
    });
    return mapMissionRecord(records[0]);
  }

  cleanupStore();
  const created: TaxiMission = {
    id: crypto.randomUUID(),
    creatorTgId: payload.creatorTgId,
    creatorName: payload.creatorName.trim(),
    creatorUsername: payload.creatorUsername?.trim() || undefined,
    creatorPhotoUrl: payload.creatorPhotoUrl?.trim() || undefined,
    title: payload.title.trim(),
    destination: payload.destination.trim(),
    budgetPerSeat: payload.budgetPerSeat,
    seatsNeeded: payload.seatsNeeded,
    routeCode: routeCode || undefined,
    latitude: payload.latitude,
    longitude: payload.longitude,
    createdAt: new Date().toISOString(),
    expiresAt,
  };
  getStore().missions.unshift(created);
  return created;
}

export async function listMissions(options: {
  latitude?: number;
  longitude?: number;
  radiusMeters?: number;
}): Promise<TaxiMission[]> {
  const { latitude, longitude } = options;
  const radiusMeters = options.radiusMeters ?? DEFAULT_RADIUS_METERS * 2;

  if (hasSupabase()) {
    const records = await supabaseFetch<Record<string, unknown>[]>(
      buildPath("taxi_missions", {
        select: "*",
        expires_at: `gt.${new Date().toISOString()}`,
        order: "created_at.desc",
        limit: 60,
      }),
    );
    return records
      .map(mapMissionRecord)
      .map((item) => ({
        ...item,
        distanceMeters:
          latitude !== undefined && longitude !== undefined
            ? distanceMeters(latitude, longitude, item.latitude, item.longitude)
            : undefined,
      }))
      .filter(
        (item) =>
          item.distanceMeters === undefined || item.distanceMeters <= radiusMeters,
      )
      .sort(
        (left, right) =>
          (left.distanceMeters ?? Number.MAX_SAFE_INTEGER) -
          (right.distanceMeters ?? Number.MAX_SAFE_INTEGER),
      );
  }

  cleanupStore();
  return getStore()
    .missions.map((item) => ({
      ...item,
      distanceMeters:
        latitude !== undefined && longitude !== undefined
          ? distanceMeters(latitude, longitude, item.latitude, item.longitude)
          : undefined,
    }))
    .filter(
      (item) => item.distanceMeters === undefined || item.distanceMeters <= radiusMeters,
    )
    .sort(
      (left, right) =>
        (left.distanceMeters ?? Number.MAX_SAFE_INTEGER) -
        (right.distanceMeters ?? Number.MAX_SAFE_INTEGER),
    );
}

export async function listMessages(roomId: string): Promise<RoomMessage[]> {
  const normalizedRoom = normalizeRouteCode(roomId);
  if (!normalizedRoom) {
    return [];
  }

  if (hasSupabase()) {
    const records = await supabaseFetch<Record<string, unknown>[]>(
      buildPath("room_messages", {
        select: "*",
        room_id: `eq.${normalizedRoom}`,
        order: "created_at.asc",
        limit: 200,
      }),
    );
    return records.map(mapMessageRecord);
  }

  cleanupStore();
  return getStore()
    .messages.filter((item) => item.roomId === normalizedRoom)
    .sort(
      (left, right) =>
        new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime(),
    );
}

export async function postMessage(payload: MessagePayload): Promise<RoomMessage> {
  const roomId = normalizeRouteCode(payload.roomId);
  if (!roomId) {
    throw new Error("Room ID is required.");
  }

  if (hasSupabase()) {
    const records = await supabaseFetch<Record<string, unknown>[]>("room_messages", {
      method: "POST",
      headers: {
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        room_id: roomId,
        author_tg_id: payload.authorTgId,
        author_name: payload.authorName.trim(),
        author_photo_url: payload.authorPhotoUrl?.trim() || null,
        text: payload.text.trim(),
      }),
    });
    return mapMessageRecord(records[0]);
  }

  cleanupStore();
  const created: RoomMessage = {
    id: crypto.randomUUID(),
    roomId,
    authorTgId: payload.authorTgId,
    authorName: payload.authorName.trim(),
    authorPhotoUrl: payload.authorPhotoUrl?.trim() || undefined,
    text: payload.text.trim(),
    createdAt: new Date().toISOString(),
  };
  getStore().messages.push(created);
  return created;
}
