export const ACTIVE_WINDOW_MS = 2 * 60 * 60 * 1000;
export const DEFAULT_RADIUS_METERS = 1200;
export const CHECKIN_RATE_LIMIT_MS = 30_000;
export const MISSION_RATE_LIMIT_MS = 45_000;
export const MESSAGE_RATE_LIMIT_MS = 5_000;

export function normalizeRouteCode(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^0-9a-zа-яё_-]/gi, "");
}

export function isExpired(iso: string): boolean {
  return new Date(iso).getTime() <= Date.now();
}

export function futureIso(deltaMs: number): string {
  return new Date(Date.now() + deltaMs).toISOString();
}
