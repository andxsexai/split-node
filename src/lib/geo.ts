export function distanceMeters(
  originLat: number,
  originLng: number,
  targetLat: number,
  targetLng: number,
): number {
  const earthRadius = 6_371_000;
  const toRadians = (value: number) => (value * Math.PI) / 180;
  const dLat = toRadians(targetLat - originLat);
  const dLng = toRadians(targetLng - originLng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(originLat)) *
      Math.cos(toRadians(targetLat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(earthRadius * c);
}

export function buildMapEmbedUrl(latitude: number, longitude: number): string {
  const latPad = 0.008;
  const lngPad = 0.012;
  const bbox = [
    (longitude - lngPad).toFixed(6),
    (latitude - latPad).toFixed(6),
    (longitude + lngPad).toFixed(6),
    (latitude + latPad).toFixed(6),
  ].join("%2C");
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${latitude.toFixed(6)}%2C${longitude.toFixed(6)}`;
}

export function projectToRadar(
  originLat: number,
  originLng: number,
  targetLat: number,
  targetLng: number,
  radiusMeters: number,
): { left: number; top: number } {
  const latMeters = (targetLat - originLat) * 111_320;
  const lngMeters =
    (targetLng - originLng) * 111_320 * Math.cos((originLat * Math.PI) / 180);
  const scale = Math.max(radiusMeters, 250);
  const left = Math.min(92, Math.max(8, 50 + (lngMeters / scale) * 38));
  const top = Math.min(92, Math.max(8, 50 - (latMeters / scale) * 38));
  return { left, top };
}
