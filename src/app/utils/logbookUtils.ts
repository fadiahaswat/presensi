import type { AgendaRapatRecord } from "../types/agendaRapat";

export interface LogbookTaskItem {
  done: boolean;
  completedAt?: string;
  notes?: string;
  stepsCount?: number;
  gpsVerified?: boolean;
  subChoice?: "tahfizh" | "piket";
  photoUrl?: string;
  photoTakenAt?: string;
  photoSource?: "camera" | "preset" | "gallery";
  photoUserAvatar?: string;
}

export interface JurnalLogbookEntry {
  tahajjud: LogbookTaskItem;
  bakdaSubuh: LogbookTaskItem;
  cekSakit: LogbookTaskItem;
  sisirSekolah?: LogbookTaskItem;
  jagaGerbang?: LogbookTaskItem;
  oprakJumat?: LogbookTaskItem;
  kerjaBakti?: LogbookTaskItem;
  oprakAshar: LogbookTaskItem;
  oprakMandi: LogbookTaskItem;
  sisirMaghrib: LogbookTaskItem;
  bakdaMaghrib: LogbookTaskItem;
  belajarMalam: LogbookTaskItem;
  cekTidur: LogbookTaskItem;
  generalNotes?: string;
  [key: string]: any;
}

export type LogbookStorage = Record<string, Record<string, JurnalLogbookEntry>>; // musyrifId -> date -> entry

export interface TaskDefinition {
  key: string;
  number: number;
  title: string;
  shortDesc: string;
  timeWindow: string;
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
  icon: string;
  category: "Pagi" | "Siang" | "Sore" | "Malam" | "Agenda Rapat";
  isPatrol?: boolean;
  targetSteps?: number;
  allowSubChoice?: boolean;
  photoRequirement?: "mandatory" | "optional";
  isDynamicAgenda?: boolean;
  agendaVenue?: { lat?: number; lng?: number; radius?: number; name?: string };
}

/**
 * Mendapatkan daftar tugas logbook dinamis berdasarkan hari dalam sepekan (Senin - Ahad).
 * - Senin - Sabtu Subuh: Pilihan Tahfizh (standar) vs Piket Asrama (wajib patroli 200 langkah).
 * - Senin & Selasa Maghrib: Pembelajaran Bahasa (wajib patroli 200 langkah).
 * - Rabu Maghrib: Pengecekan Catatan Santri (standar).
 * - Kamis Maghrib: Tahsin & Ba'da Isya: Baca Surat Al-Kahfi (wajib patroli 200 langkah).
 * - Jumat 11:00: Mengoprak-oprak Shalat Jum'at (wajib patroli 200 langkah) & Maghrib Tahsin.
 * - Ahad Subuh: Mendampingi Muhadatsah (wajib patroli 200 langkah).
 * - Ahad 06:00 - 07:15: Mendampingi Kerja Bakti Asrama (wajib patroli 200 langkah).
 */
export function getLogbookTasksForDate(
  dateStr?: string,
  subChoiceMap?: Record<string, "tahfizh" | "piket">,
  musyrifId?: string,
  agendaList?: AgendaRapatRecord[]
): TaskDefinition[] {
  let dayOfWeek = 1; // Default Senin
  if (dateStr) {
    const parts = dateStr.split("-").map(Number);
    if (parts.length === 3) {
      dayOfWeek = new Date(parts[0], parts[1] - 1, parts[2]).getDay();
    }
  } else {
    dayOfWeek = new Date().getDay();
  }

  const isAhad = dayOfWeek === 0;
  const isSeninOrSelasa = dayOfWeek === 1 || dayOfWeek === 2;
  const isRabu = dayOfWeek === 3;
  const isKamis = dayOfWeek === 4;
  const isJumat = dayOfWeek === 5;

  const currentSubChoice = subChoiceMap?.["bakdaSubuh"] || "tahfizh";
  const isSubuhPiket = currentSubChoice === "piket";

  const tasks: TaskDefinition[] = [];
  let num = 1;

  // 1. Membangunkan Pagi & Shalat Tahajjud (Setiap Hari - Wajib Patroli 200 Lkg, Foto Sunnah)
  tasks.push({
    key: "tahajjud",
    number: num++,
    title: "Membangunkan Pagi & Shalat Tahajjud",
    shortDesc: "Membangunkan santri di kamar untuk Qiyamul Lail & shalat malam",
    timeWindow: "03:30 – 04:30 WIB",
    startHour: 3,
    startMinute: 30,
    endHour: 4,
    endMinute: 30,
    icon: "moon",
    category: "Pagi",
    isPatrol: true,
    targetSteps: 200,
    photoRequirement: "optional"
  });

  // 2. Sesi Ba'da Shubuh
  if (isAhad) {
    tasks.push({
      key: "bakdaSubuh",
      number: num++,
      title: "Mendampingi Muhadatsah Pagi",
      shortDesc: "Mendampingi latihan percakapan bahasa Arab/Inggris santai di asrama",
      timeWindow: "05:15 – 06:15 WIB",
      startHour: 5,
      startMinute: 15,
      endHour: 6,
      endMinute: 15,
      icon: "book",
      category: "Pagi",
      isPatrol: true,
      targetSteps: 200,
      photoRequirement: "optional"
    });
  } else {
    tasks.push({
      key: "bakdaSubuh",
      number: num++,
      title: isSubuhPiket ? "Piket Kebersihan Asrama Ba'da Subuh" : "Halaqah Tahfizh Ba'da Subuh",
      shortDesc: isSubuhPiket
        ? "Kontrol & penyisiran piket kebersihan pagi asrama (Wajib Patroli 200 Langkah)"
        : "Mendampingi halaqah Al-Qur'an & setoran tahfizh santri ba'da Subuh",
      timeWindow: "05:15 – 06:00 WIB",
      startHour: 5,
      startMinute: 15,
      endHour: 6,
      endMinute: 0,
      icon: isSubuhPiket ? "sparkles" : "book",
      category: "Pagi",
      isPatrol: isSubuhPiket,
      targetSteps: isSubuhPiket ? 200 : undefined,
      allowSubChoice: true,
      photoRequirement: isSubuhPiket ? "mandatory" : "optional"
    });
  }

  // 3. Memeriksa Santri yang Sakit (Senin - Sabtu: Wajib Patroli, Foto Sunnah, Ahad Libur/Tidak Ada)
  if (!isAhad) {
    tasks.push({
      key: "cekSakit",
      number: num++,
      title: "Memeriksa Santri yang Sakit",
      shortDesc: "Pengecekan kamar santri yang sakit, pemberian obat / lapor pamong",
      timeWindow: "06:00 – 06:45 WIB",
      startHour: 6,
      startMinute: 0,
      endHour: 6,
      endMinute: 45,
      icon: "stethoscope",
      category: "Pagi",
      isPatrol: true,
      targetSteps: 200,
      photoRequirement: "optional"
    });
  }

  // 4 & 5. Agenda Pagi: Kerja Bakti (Ahad) vs Berangkat Sekolah & Jaga Gerbang (Senin-Sabtu)
  if (isAhad) {
    tasks.push({
      key: "kerjaBakti",
      number: num++,
      title: "Mendampingi Kerja Bakti Asrama",
      shortDesc: "Mendampingi dan mengontrol kerja bakti gotong royong kebersihan akbar asrama & kamar",
      timeWindow: "06:00 – 07:15 WIB",
      startHour: 6,
      startMinute: 0,
      endHour: 7,
      endMinute: 15,
      icon: "sparkles",
      category: "Pagi",
      isPatrol: true,
      targetSteps: 200,
      photoRequirement: "optional"
    });
  } else {
    tasks.push({
      key: "sisirSekolah",
      number: num++,
      title: "Menyisir Kamar saat Berangkat Sekolah",
      shortDesc: "Memastikan semua santri berangkat ke madrasah & kamar terkunci rapi",
      timeWindow: "06:45 – 07:15 WIB",
      startHour: 6,
      startMinute: 45,
      endHour: 7,
      endMinute: 15,
      icon: "door",
      category: "Pagi",
      isPatrol: true,
      targetSteps: 200,
      photoRequirement: "optional"
    });

    tasks.push({
      key: "jagaGerbang",
      number: num++,
      title: "Menjaga Gerbang Asrama",
      shortDesc: "Menjaga ketertiban keluar-masuk santri dan tamu asrama",
      timeWindow: "07:00 – 07:30 WIB",
      startHour: 7,
      startMinute: 0,
      endHour: 7,
      endMinute: 30,
      icon: "shield",
      category: "Pagi",
      isPatrol: true,
      targetSteps: 200,
      photoRequirement: "optional"
    });
  }

  // Khusus Hari Jumat: Mengoprak-oprak Shalat Jum'at (11:00 - 12:00 WIB - Wajib Patroli, Foto Sunnah)
  if (isJumat) {
    tasks.push({
      key: "oprakJumat",
      number: num++,
      title: "Mengoprak-oprak Shalat Jum'at",
      shortDesc: "Menyisir kamar santri agar segera mandi, berpakaian muslim bersih, dan berangkat ke masjid",
      timeWindow: "11:00 – 12:00 WIB",
      startHour: 11,
      startMinute: 0,
      endHour: 12,
      endMinute: 0,
      icon: "sun",
      category: "Siang",
      isPatrol: true,
      targetSteps: 200,
      photoRequirement: "optional"
    });
  }

  // 6. Menyisir Kamar untuk Shalat Ashar (Setiap Hari - Wajib Patroli 200 Lkg, Opsional Foto)
  tasks.push({
    key: "oprakAshar",
    number: num++,
    title: "Menyisir Kamar untuk Shalat Ashar",
    shortDesc: "Mengoprak-oprak santri di kamar untuk shalat Ashar (H-30 s/d H+15 adzan)",
    timeWindow: "14:45 – 15:45 WIB",
    startHour: 14,
    startMinute: 45,
    endHour: 15,
    endMinute: 45,
    icon: "sun",
    category: "Sore",
    isPatrol: true,
    targetSteps: 200,
    photoRequirement: "optional"
  });

  // 7. Mengoprak-oprak Mandi Sore (Setiap Hari - Wajib Foto & Patroli)
  tasks.push({
    key: "oprakMandi",
    number: num++,
    title: "Mengoprak-oprak Mandi Sore",
    shortDesc: "Memastikan santri tertib mandi sore, berpakaian rapi dan siap ke masjid",
    timeWindow: "16:45 – 17:30 WIB",
    startHour: 16,
    startMinute: 45,
    endHour: 17,
    endMinute: 30,
    icon: "sparkles",
    category: "Sore",
    isPatrol: true,
    targetSteps: 200,
    photoRequirement: "optional"
  });

  // 8. Menyisir Kamar Menjelang Maghrib (Setiap Hari - Wajib Patroli 200 Lkg, Opsional Foto)
  tasks.push({
    key: "sisirMaghrib",
    number: num++,
    title: "Menyisir Kamar Menjelang Maghrib",
    shortDesc: "Menyisir kamar santri jelang shalat Maghrib (H-30 s/d H+15 adzan)",
    timeWindow: "17:25 – 18:15 WIB",
    startHour: 17,
    startMinute: 25,
    endHour: 18,
    endMinute: 15,
    icon: "moon",
    category: "Sore",
    isPatrol: true,
    targetSteps: 200,
    photoRequirement: "optional"
  });

  // 9. Agenda Ba'da Maghrib
  if (isSeninOrSelasa) {
    tasks.push({
      key: "bakdaMaghrib",
      number: num++,
      title: "Mendampingi Pembelajaran Bahasa",
      shortDesc: "Mendampingi dan mengontrol pembinaan kosa kata/mufradat & percakapan bahasa santri",
      timeWindow: "18:00 – 19:00 WIB",
      startHour: 18,
      startMinute: 0,
      endHour: 19,
      endMinute: 0,
      icon: "book",
      category: "Malam",
      isPatrol: true,
      targetSteps: 200,
      photoRequirement: "optional"
    });
  } else if (isRabu) {
    tasks.push({
      key: "bakdaMaghrib",
      number: num++,
      title: "Pengecekan Catatan Santri",
      shortDesc: "Pemeriksaan kelengkapan buku catatan pelajaran dan kedisiplinan belajar santri",
      timeWindow: "18:00 – 19:00 WIB",
      startHour: 18,
      startMinute: 0,
      endHour: 19,
      endMinute: 0,
      icon: "book",
      category: "Malam",
      isPatrol: false,
      photoRequirement: "mandatory"
    });
  } else if (isKamis || isJumat) {
    tasks.push({
      key: "bakdaMaghrib",
      number: num++,
      title: "Mendampingi Pembelajaran Tahsin Al-Qur'an",
      shortDesc: "Mendampingi tahsin, talaqqi, dan perbaikan tajwid bacaan Al-Qur'an santri",
      timeWindow: "18:00 – 19:00 WIB",
      startHour: 18,
      startMinute: 0,
      endHour: 19,
      endMinute: 0,
      icon: "book",
      category: "Malam",
      isPatrol: false,
      photoRequirement: "mandatory"
    });
  } else {
    // Sabtu & Ahad
    tasks.push({
      key: "bakdaMaghrib",
      number: num++,
      title: "Mendampingi Pembelajaran Ba'da Maghrib",
      shortDesc: "Mendampingi tahsin, tilawah Qur'an, dan pembelajaran malam santri",
      timeWindow: "18:00 – 19:00 WIB",
      startHour: 18,
      startMinute: 0,
      endHour: 19,
      endMinute: 0,
      icon: "book",
      category: "Malam",
      isPatrol: false,
      photoRequirement: "mandatory"
    });
  }

  // 10. Agenda Ba'da Isya / Belajar Malam
  if (isKamis) {
    tasks.push({
      key: "belajarMalam",
      number: num++,
      title: "Mendampingi Pembacaan Surat Al-Kahfi",
      shortDesc: "Menyisir dan mendampingi santri membaca Surat Al-Kahfi bersama di malam Jum'at",
      timeWindow: "19:30 – 21:00 WIB",
      startHour: 19,
      startMinute: 30,
      endHour: 21,
      endMinute: 0,
      icon: "book",
      category: "Malam",
      isPatrol: true,
      targetSteps: 200,
      photoRequirement: "optional"
    });
  } else {
    tasks.push({
      key: "belajarMalam",
      number: num++,
      title: "Mendampingi Belajar Malam Mandiri",
      shortDesc: "Mendampingi jam belajar malam santri dan kedisiplinan asrama",
      timeWindow: "19:00 – 20:30 WIB",
      startHour: 19,
      startMinute: 0,
      endHour: 20,
      endMinute: 30,
      icon: "graduation",
      category: "Malam",
      isPatrol: true,
      targetSteps: 200,
      photoRequirement: "optional"
    });
  }

  // 11. Menyisir Kamar untuk Tidur (Setiap Hari - Wajib Foto & Patroli)
  tasks.push({
    key: "cekTidur",
    number: num++,
    title: "Menyisir Kamar untuk Tidur",
    shortDesc: "Memastikan lampu kamar dimatikan, pintu terkunci, dan santri tidur tertib",
    timeWindow: "20:30 – 22:00 WIB",
    startHour: 20,
    startMinute: 30,
    endHour: 22,
    endMinute: 0,
    icon: "bed",
    category: "Malam",
    isPatrol: true,
    targetSteps: 200,
    photoRequirement: "optional"
  });

  // Dynamic Agenda & Meeting Tasks Injection (Only for invited musyrif on the event date)
  if (dateStr && musyrifId && Array.isArray(agendaList) && agendaList.length > 0) {
    const matchingAgendas = agendaList.filter(ag =>
      ag.date === dateStr && Array.isArray(ag.invitedMusyrifIds) && ag.invitedMusyrifIds.includes(musyrifId)
    );

    matchingAgendas.forEach(ag => {
      const [sH, sM] = (ag.startTime || "09:00").split(":").map(Number);
      const [eH, eM] = (ag.endTime || "11:30").split(":").map(Number);
      tasks.push({
        key: `agenda_${ag.id}`,
        number: num++,
        title: ag.title,
        shortDesc: `${ag.category === "rapat" ? "Rapat Koordinasi" : ag.category === "pengajian" ? "Pengajian & Kajian" : "Pertemuan Musyrif"} • ${ag.locationName} (${ag.startTime} – ${ag.endTime} WIB)`,
        timeWindow: `${ag.startTime} – ${ag.endTime} WIB`,
        startHour: isNaN(sH) ? 9 : sH,
        startMinute: isNaN(sM) ? 0 : sM,
        endHour: isNaN(eH) ? 11 : eH,
        endMinute: isNaN(eM) ? 30 : eM,
        icon: "users",
        category: "Agenda Rapat",
        isPatrol: false,
        targetSteps: 0,
        photoRequirement: "mandatory",
        isDynamicAgenda: true,
        agendaVenue: {
          lat: ag.locationLat,
          lng: ag.locationLng,
          radius: ag.locationRadius || 150,
          name: ag.locationName
        }
      });
    });
  }

  return tasks;
}

export const LOGBOOK_TASKS: TaskDefinition[] = getLogbookTasksForDate();

/**
 * Helper universal untuk memverifikasi apakah suatu item tugas logbook berstatus selesai/terpenuhi.
 * Menangani boolean true, string "TRUE"/"true", angka 1, atau keberadaan bukti foto / timestamp penyelesaian.
 */
export function isLogbookTaskCompleted(task: any): boolean {
  if (!task || typeof task !== "object") return false;
  if (task.done === true || task.done === "TRUE" || task.done === "true" || task.done === 1) return true;
  if ((task.photoUrl || task.completedAt) && task.done !== false && task.done !== "false" && task.done !== "FALSE") return true;
  return false;
}

export const EMPTY_LOGBOOK: JurnalLogbookEntry = {
  tahajjud: { done: false },
  bakdaSubuh: { done: false, subChoice: "tahfizh" },
  cekSakit: { done: false },
  sisirSekolah: { done: false },
  jagaGerbang: { done: false },
  oprakJumat: { done: false },
  kerjaBakti: { done: false },
  oprakAshar: { done: false },
  oprakMandi: { done: false },
  sisirMaghrib: { done: false },
  bakdaMaghrib: { done: false },
  belajarMalam: { done: false },
  cekTidur: { done: false }
};
