import { format } from "date-fns";

export type PrayerSlot = "subuh" | "ashar" | "maghrib";
export type AttendanceStatus = "hadir" | "sakit" | "izin" | "alfa";

export interface AttendanceRecord {
  musyrifId: string;
  date: string;
  subuh?: AttendanceStatus;
  ashar?: AttendanceStatus;
  maghrib?: AttendanceStatus;
  subuhNote?: string;
  asharNote?: string;
  maghribNote?: string;
  markedBy?: string;
}

export interface PrayerTimeItem {
  key: string;
  name: string;
  time: string;
  raw: number;
}

/**
 * PRAYER TIME CALCULATOR (Muhammadiyah / KHGT Standard)
 */
export function calcPrayerTimes(date: Date, lat = -7.807631, lon = 110.350905, tz = 7): PrayerTimeItem[] {
  const toR = (d: number) => (d * Math.PI) / 180;
  const toD = (r: number) => (r * 180) / Math.PI;
  const fix = (h: number) => ((h % 24) + 24) % 24;

  let y = date.getFullYear(), m = date.getMonth() + 1;
  const d = date.getDate();
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  const jd = Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;

  const D  = jd - 2451545.0;
  const g  = toR((357.529 + 0.98560028 * D) % 360);
  const q  = (280.459 + 0.98564736 * D) % 360;
  const L  = toR((q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) % 360);
  const e  = toR(23.439 - 0.00000036 * D);
  const RA = toD(Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))) / 15;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const EqT = q / 15 - ((RA + 360) % 24);

  const transit = 12 + tz - lon / 15 - EqT;
  const latR = toR(lat);

  function ha(angle: number) {
    const c = (Math.sin(toR(angle)) - Math.sin(latR) * Math.sin(dec)) / (Math.cos(latR) * Math.cos(dec));
    if (c < -1 || c > 1) return NaN;
    return toD(Math.acos(c)) / 15;
  }

  // Ashar: bayang-bayang 1 kali panjang benda + bayang-bayang zawal
  const asrAlt = toD(Math.atan(1 / (1 + Math.tan(Math.abs(latR - dec)))));

  const fmt = (h: number) => {
    if (isNaN(h)) return "--:--";
    const totalMinutes = Math.round(fix(h) * 60);
    const hh = Math.floor(totalMinutes / 60) % 24;
    const mm = totalMinutes % 60;
    return `${String(hh).padStart(2,"0")}:${String(mm).padStart(2,"0")}`;
  };

  const subuhRaw = transit - ha(-18) + 2 / 60; // Muhammadiyah -18° + 2m ihtiyat
  const terbitRaw = transit - ha(-0.8333);
  const dhuhrRaw = transit + 2 / 60;
  const asrRaw = transit + ha(asrAlt) + 2 / 60;
  const maghribRaw = transit + ha(-1) + 2 / 60;
  const ishaRaw = transit + ha(-18) + 2 / 60;

  return [
    { key:"subuh",   name:"Subuh",   time: fmt(subuhRaw),   raw: subuhRaw },
    { key:"terbit",  name:"Terbit",  time: fmt(terbitRaw),  raw: terbitRaw },
    { key:"dhuhr",   name:"Dzuhur",  time: fmt(dhuhrRaw),   raw: dhuhrRaw },
    { key:"asr",     name:"Ashar",   time: fmt(asrRaw),     raw: asrRaw },
    { key:"maghrib", name:"Maghrib", time: fmt(maghribRaw), raw: maghribRaw },
    { key:"isha",    name:"Isya",    time: fmt(ishaRaw),    raw: ishaRaw },
  ];
}

export const PRESENSI_OPEN_BEFORE_MINUTES = 0;
export const PRESENSI_CLOSE_HOURS_SUBUH = 5.5;  // 05:30 WIB
export const PRESENSI_CLOSE_HOURS_ASHAR = 15.5; // 15:30 WIB
export const PRESENSI_CLOSE_HOURS_MAGHRIB = 19.0; // 19:00 WIB

export interface PresensiTimeWindow {
  openTime: number;      // Decimal hour (e.g., 4.5 = 04:30)
  closeTime: number;     // Decimal hour (e.g., 5.5 = 05:30)
  openDisplay: string;   // "04:30"
  closeDisplay: string;  // "05:30"
  prayerTime: number;    // Raw prayer time decimal (e.g., 4.5 = 04:30)
  prayerDisplay: string; // "04:30"
}

/**
 * Hitung jendela waktu presensi berdasarkan waktu sholat
 */
export function getPresensiTimeWindow(
  slot: PrayerSlot,
  date: Date = new Date()
): PresensiTimeWindow {
  const prayerTimes = calcPrayerTimes(date, -7.807631, 110.350905, 7);
  const prayerKey = slot === "ashar" ? "asr" : slot;
  const prayerObj = prayerTimes.find(p => p.key === prayerKey);

  const defaultPrayerRaw = slot === "subuh" ? 4.5 : slot === "ashar" ? 15.2 : 17.75;
  const prayerRaw = prayerObj?.raw ?? defaultPrayerRaw;
  const openTime = prayerRaw;

  const closeTime = slot === "subuh" 
    ? PRESENSI_CLOSE_HOURS_SUBUH 
    : slot === "ashar" 
    ? PRESENSI_CLOSE_HOURS_ASHAR 
    : PRESENSI_CLOSE_HOURS_MAGHRIB;

  const fmtHour = (h: number): string => {
    const normalized = ((h % 24) + 24) % 24;
    const totalMinutes = Math.round(normalized * 60);
    const hour = Math.floor(totalMinutes / 60) % 24;
    const min = totalMinutes % 60;
    return `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  };

  return {
    openTime,
    closeTime,
    openDisplay: fmtHour(openTime),
    closeDisplay: fmtHour(closeTime),
    prayerTime: prayerRaw,
    prayerDisplay: prayerObj?.time ?? fmtHour(prayerRaw),
  };
}

export const AUTO_ALFA_START_DATE = "2026-09-01";
export const AUTO_ALFA_ASHAR_START_DATE = "2026-09-18";
// Tanggal mulai efektif auto alfa khusus Asrama 8 (8A, 8B, 8C) - belum aktif/dihitung
export const ASRAMA_8_AUTO_ALFA_START_DATE = "2099-12-31";

// Daftar ID Musyrif Asrama 8 (8A, 8B, 8C)
export const ASRAMA_8_MUSYRIF_IDS = new Set([
  "m51", // Habib Fajar Rohman (Asrama 8C)
  "m52", // Muhammad Rafif Said (Asrama 8A)
  "m53", // Gilang Cahya Ghufroni (Asrama 8A)
  "m54", // Hilmy Muwafaq 'Adman (Asrama 8A)
  "m55", // Aflah Naufal Nabiih (Asrama 8A)
  "m41", // Wildan Faalul Abror (Asrama 8C)
  "m42", // Rahmat Khoirul Anwar (Asrama 8B)
  "m43", // Muhammad Rafi Feriansyah (Asrama 8B)
  "m44", // Muhammad Syahrul Mubarok (Asrama 8B)
]);

/**
 * Cek apakah sebuah musyrifId adalah musyrif Asrama 8 (8A, 8B, 8C)
 */
export function isAsrama8MusyrifId(musyrifId?: string): boolean {
  if (!musyrifId) return false;
  return ASRAMA_8_MUSYRIF_IDS.has(musyrifId);
}

/**
 * Cek apakah sebuah nama asrama adalah Asrama 8 (8A, 8B, 8C)
 */
export function isAsrama8(asrama?: string): boolean {
  if (!asrama) return false;
  const lower = asrama.toLowerCase();
  return lower.includes("asrama 8") || lower.includes("asrama 8a") || lower.includes("asrama 8b") || lower.includes("asrama 8c") || lower.includes("8a") || lower.includes("8b") || lower.includes("8c");
}

/**
 * Evaluasi status presensi efektif
 */
export function getEffectiveAttendanceStatus(
  record: AttendanceRecord | undefined,
  slot: PrayerSlot,
  dateStr: string,
  now: Date = new Date(),
  asrama?: string
): AttendanceStatus | undefined {
  if (record?.[slot]) return record[slot];
  
  // Jika musyrif berasal dari Asrama 8 (baik dicek lewat nama asrama maupun musyrifId), auto-alfa belum berlaku
  const isFromAsrama8 = (asrama && isAsrama8(asrama)) || (record?.musyrifId && isAsrama8MusyrifId(record.musyrifId));
  if (isFromAsrama8) {
    if (dateStr < ASRAMA_8_AUTO_ALFA_START_DATE) return undefined;
  }

  const effectiveStartDate = slot === "ashar" ? AUTO_ALFA_ASHAR_START_DATE : AUTO_ALFA_START_DATE;
  if (dateStr < effectiveStartDate) return undefined;

  const today = format(now, "yyyy-MM-dd");
  if (dateStr > today) return undefined;

  if (dateStr < today) {
    return "alfa";
  }

  const timeWindow = getPresensiTimeWindow(slot, now);
  const nowH = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  if (nowH > timeWindow.closeTime) {
    return "alfa";
  }

  return undefined;
}

// ─────────────────────────────────────────────────────────────────────────────
// QIBLA & MECCA DISTANCE
// ─────────────────────────────────────────────────────────────────────────────
export const KAABA = { lat: 21.4225, lon: 39.8262 };

export function getQiblaAngle(lat: number, lon: number): number {
  const toR = (d: number) => d * Math.PI / 180;
  const kLat = toR(KAABA.lat), kLon = toR(KAABA.lon), uLat = toR(lat), dLon = kLon - toR(lon);
  const y = Math.sin(dLon) * Math.cos(kLat);
  const x = Math.cos(uLat) * Math.sin(kLat) - Math.sin(uLat) * Math.cos(kLat) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
}

export function getMeccaDist(lat: number, lon: number): number {
  const toR = (d: number) => d * Math.PI / 180;
  const R = 6371, dLat = toR(KAABA.lat - lat), dLon = toR(KAABA.lon - lon);
  const a = Math.sin(dLat/2)**2 + Math.cos(toR(lat)) * Math.cos(toR(KAABA.lat)) * Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}
