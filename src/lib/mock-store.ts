import type { RoomMessage, TaxiMission, TravelNode } from "@/types/split-node";
import { ACTIVE_WINDOW_MS, isExpired } from "@/lib/shared";

interface MockStore {
  nodes: TravelNode[];
  missions: TaxiMission[];
  messages: RoomMessage[];
  rateLimits: Map<string, number>;
}

declare global {
  var __splitNodeStore: MockStore | undefined;
}

export function getStore(): MockStore {
  if (!globalThis.__splitNodeStore) {
    globalThis.__splitNodeStore = {
      nodes: [],
      missions: [],
      messages: [],
      rateLimits: new Map<string, number>(),
    };
  }
  return globalThis.__splitNodeStore;
}

export function cleanupStore(): void {
  const store = getStore();
  const cutoff = Date.now() - ACTIVE_WINDOW_MS;

  store.nodes = store.nodes.filter((item) => !isExpired(item.expiresAt));
  store.missions = store.missions.filter((item) => !isExpired(item.expiresAt));
  store.messages = store.messages.filter(
    (item) => new Date(item.createdAt).getTime() >= cutoff,
  );

  for (const [key, timestamp] of store.rateLimits.entries()) {
    if (Date.now() - timestamp > 10 * 60 * 1000) {
      store.rateLimits.delete(key);
    }
  }
}

export function touchRateLimit(key: string, windowMs: number): number {
  cleanupStore();
  const store = getStore();
  const now = Date.now();
  const previous = store.rateLimits.get(key) ?? 0;

  if (now - previous < windowMs) {
    return windowMs - (now - previous);
  }

  store.rateLimits.set(key, now);
  return 0;
}
