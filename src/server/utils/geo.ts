/**
 * Geographic distance and delivery ETA calculation utilities.
 *
 * Distance Formula: Haversine great-circle distance between user coordinates
 * (or city center fallback when user lat/lng is not set) and restaurant lat/lng.
 *
 * Travel Time Model:
 *   - Average urban delivery speed: 22 km/h (~2.73 min/km)
 *   - Pickup/dispatch buffer: 5 minutes
 *   - Travel minutes = ceil((distance_km / 22) * 60) + 5
 *
 * Total Delivery ETA:
 *   - ETA = max(dish.prep_minutes) + travel_minutes
 */

export const CITY_CENTERS: Record<string, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.0760, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.2090 },
  Hyderabad: { lat: 17.3850, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

const EARTH_RADIUS_KM = 6371;
const AVG_DELIVERY_SPEED_KMH = 22;
const DISPATCH_BUFFER_MINUTES = 5;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

export function getUserCoordinates(city: string, lat?: number | null, lng?: number | null): { lat: number; lng: number } {
  if (typeof lat === 'number' && typeof lng === 'number' && !Number.isNaN(lat) && !Number.isNaN(lng)) {
    return { lat, lng };
  }
  return CITY_CENTERS[city] || CITY_CENTERS.Bengaluru;
}

export function estimateTravelMinutes(distanceKm: number): number {
  return Math.max(5, Math.ceil((distanceKm / AVG_DELIVERY_SPEED_KMH) * 60) + DISPATCH_BUFFER_MINUTES);
}

export function estimateEtaMinutes(prepMinutes: number, distanceKm: number): number {
  return Math.max(1, Math.round(prepMinutes)) + estimateTravelMinutes(distanceKm);
}

export function calculateDeliveryFee(distanceKm: number, subtotal: number): number {
  if (subtotal <= 0) return 0;
  // Base ₹20 + ₹4/km capped at ₹60; free delivery above ₹500
  if (subtotal >= 500) return 0;
  return Math.min(60, Math.max(20, Math.round(20 + distanceKm * 4)));
}
