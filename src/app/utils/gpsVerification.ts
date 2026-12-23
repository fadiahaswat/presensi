// GPS Verification with Spoofing Detection
import { GPS_CONFIG } from "../config/envConfig";

export interface VerifiedLocation {
  lat: number;
  lng: number;
  accuracy: number;
  timestamp: number;
  isMocked: boolean;
  isWithinRadius: boolean;
  distanceMeters: number;
}

// Check if browser reports location as mocked
export function isLocationMocked(position: GeolocationPosition): boolean {
  const accuracy = position.coords.accuracy;
  const { latitude, longitude } = position.coords;

  // Accuracy of exactly 0m or negative is impossible on real hardware GNSS
  if (!Number.isFinite(accuracy) || accuracy <= 0) {
    return true;
  }

  // Exact integer coordinates (e.g. 0.0, 0.0) indicate uninitialized/mock GPS
  const isNullIsland = Math.abs(latitude) < 0.0001 && Math.abs(longitude) < 0.0001;
  if (isNullIsland) {
    return true;
  }

  // Exact 1-decimal placeholder coordinates (e.g., exactly -6.200000, 106.800000) with unrealistic 0-1m accuracy
  const isExactPlaceholder =
    Math.abs(latitude * 10 - Math.round(latitude * 10)) < 1e-7 &&
    Math.abs(longitude * 10 - Math.round(longitude * 10)) < 1e-7;

  return isExactPlaceholder && accuracy < 1;
}

// Calculate distance between two coordinates (Haversine formula)
export function calculateDistance(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000; // Earth's radius in meters
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Verify location is within acceptable radius of target
export async function verifyLocation(
  targetLat: number,
  targetLng: number,
  radiusMeters: number = GPS_CONFIG.DEFAULT_RADIUS_METERS
): Promise<VerifiedLocation> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Geolocation not supported"));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const isMocked = GPS_CONFIG.ALLOW_SPOOFING_DETECTION && isLocationMocked(position);
        const distance = calculateDistance(
          position.coords.latitude,
          position.coords.longitude,
          targetLat,
          targetLng
        );

        resolve({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          timestamp: position.timestamp,
          isMocked,
          isWithinRadius: distance <= radiusMeters,
          distanceMeters: Math.round(distance),
        });
      },
      (error) => {
        reject(error);
      },
      {
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 0,
      }
    );
  });
}

// Check if accuracy meets minimum requirement
export function meetsAccuracyRequirement(accuracy: number): boolean {
  return accuracy <= GPS_CONFIG.MIN_ACCURACY_METERS;
}

// Get spoofing warning message
export function getSpoofingWarning(): string {
  return "Peringatan: Lokasi terdeteksi tidak valid. Jika ini adalah kesalahan, silakan aktifkan GPS dengan mode akurat dan pastikan tidak menggunakan aplikasi fake GPS.";
}
