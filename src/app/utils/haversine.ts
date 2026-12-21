export function toRadians(value: number): number {
  return (value * Math.PI) / 180;
}

/**
 * Calculates the great-circle distance between two geographic coordinates.
 * Returns meters.
 */
export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const earthRadiusMeters = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusMeters * c;
}

export function isWithinRadiusMeters(
  userLat: number,
  userLon: number,
  refLat: number,
  refLon: number,
  radiusMeters: number,
): { distanceMeters: number; inside: boolean } {
  const distanceMeters = haversineDistanceMeters(userLat, userLon, refLat, refLon);
  return { distanceMeters, inside: distanceMeters <= radiusMeters };
}
