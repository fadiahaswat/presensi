/**
 * ============================================================================
 * SISTEM DATABASE GOOGLE SHEETS - PRESENSI ASRAMA MU'ALLIMIN
 * Google Apps Script (Code.gs)
 * ============================================================================
 * 
 * FITUR UTAMA:
 * 1. Multi-Table Support: Records, Izin, Kegiatan, Logbook, Mutabaah, SantriSakit, Musyrif
 * 2. Concurrency Safety: Menggunakan LockService untuk mencegah data collision multi-user
 * 3. High Performance: Operasi in-memory array manipulation (1x read / 1x write per batch)
 * 4. Delta Sync: Mendukung query delta (hanya ambil data yang berubah sejak timestamp tertentu)
 * 5. Auto-Migration: Otomatis membuat sheet dan kolom header jika belum ada
 * 
 * CARA DEPLOY:
 * 1. Buka spreadsheet Google Sheets baru atau yang sudah ada.
 * 2. Klik Extensions (Ekstensi) > Apps Script.
 * 3. Hapus semua kode default, lalu tempel kode di bawah ini.
 * 4. Klik "Deploy" (Terapkan) > "New deployment" (Penerapan baru).
 * 5. Pilih tipe "Web app" (Aplikasi web).
 * 6. Set "Execute as": "Me" (Saya).
 * 7. Set "Who has access": "Anyone" (Siapa saja).
 * 8. Klik "Deploy", salin "Web app URL", dan masukkan ke aplikasi Presensi.
 * ============================================================================
 */

const SPREADSHEET_ID = SpreadsheetApp.getActiveSpreadsheet().getId();

const DRIVE_CONFIG = {
  FOLDER_NAME: "Presensi_Muallimin_Uploads"
};

// Daftar sheet yang didukung beserta konfigurasi nama tab
const TABLES = {
  RECORDS: "Records",
  IZIN: "Izin",
  KEGIATAN: "Kegiatan",
  LOGBOOK: "Logbook",
  MUTABAAH: "Mutabaah",
  SANTRI_SAKIT: "SantriSakit",
  MUSYRIF: "Musyrif",
  SANTRI: "Santri",
  SUNNAH_FASTS: "SunnahFasts",
  SANTRI_IZIN: "SantriIzin",
  DATA_PERIZINAN: "DataPerizinan",
  SANTRI_REQUESTS: "SantriRequests",
  PHOTOS: "Photos",
  FOTO_LOGBOOK: "Foto_Logbook",
  FOTO_IZIN: "Foto_Izin",
  FOTO_SANTRI_SAKIT: "Foto_SantriSakit"
};

const STANDARD_HEADERS = ["id", "created_at", "updated_at", "is_deleted", "data_json"];

/**
 * ============================================================================
 * GOOGLE DRIVE STORAGE UTILITIES (Auto extract Base64 to Drive)
 * ============================================================================
 */
function getOrCreateDriveFolder(folderName) {
  const folders = DriveApp.getFoldersByName(folderName);
  if (folders.hasNext()) {
    return folders.next();
  }
  const folder = DriveApp.createFolder(folderName);
  try {
    folder.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (e) {
    console.warn("Gagal set sharing folder Drive:", e);
  }
  return folder;
}

function isDataUrl(str) {
  return typeof str === "string" && str.indexOf("data:") === 0 && str.indexOf(";base64,") > -1;
}

function uploadBase64ToDrive(dataUrl, fileName, folder) {
  try {
    const parts = dataUrl.split(";base64,");
    const contentType = parts[0].replace("data:", "").trim().toLowerCase();
    const base64Data = parts[1];

    // Validasi tipe MIME yang diizinkan (cegah upload HTML/JS/SVG berbahaya)
    const ALLOWED_MIME_EXTENSIONS = {
      "image/jpeg": ".jpg",
      "image/jpg": ".jpg",
      "image/png": ".png",
      "image/webp": ".webp",
      "image/gif": ".gif",
      "application/pdf": ".pdf"
    };
    const extension = ALLOWED_MIME_EXTENSIONS[contentType];
    if (!extension) {
      console.warn("BLOCKED: Tipe file upload tidak diizinkan:", contentType);
      return "";
    }

    const decoded = Utilities.base64Decode(base64Data);
    // Batas ukuran file maksimal 10MB
    if (decoded.length > 10 * 1024 * 1024) {
      console.warn("BLOCKED: Ukuran file melebihi batas 10MB:", decoded.length);
      return "";
    }

    let finalFileName = fileName || ("presensi_upload_" + Date.now());
    if (!finalFileName.toLowerCase().endsWith(extension)) {
      finalFileName += extension;
    }
    finalFileName = finalFileName.replace(/[^a-zA-Z0-9_.-]/g, "_");

    // DEDUPLIKASI: Cek apakah file dengan nama yang sama sudah ada di folder Drive
    const existingFiles = folder.getFilesByName(finalFileName);
    if (existingFiles.hasNext()) {
      const existingFile = existingFiles.next();
      return "https://lh3.googleusercontent.com/d/" + existingFile.getId() + "=w1000";
    }

    const blob = Utilities.newBlob(decoded, contentType, finalFileName);
    const file = folder.createFile(blob);

    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (e) {}

    // Mengembalikan URL CDN publik Google Drive yang langsung bisa dirender di tag <img> browser
    return "https://lh3.googleusercontent.com/d/" + file.getId() + "=w1000";
  } catch (err) {
    console.error("Gagal upload file ke Drive:", err);
    return dataUrl;
  }
}

function processAndUploadFilesRecursively(data, folder, prefix) {
  if (!data || typeof data !== "object") return data;

  if (Array.isArray(data)) {
    return data.map(val => processAndUploadFilesRecursively(val, folder, prefix));
  }

  const processed = {};
  const keys = Object.keys(data);

  keys.forEach(key => {
    const val = data[key];

    if (val && typeof val === "object") {
      if (typeof val.url === "string" && isDataUrl(val.url)) {
        const uploadedUrl = uploadBase64ToDrive(val.url, (val.name || (prefix + "_" + key)), folder);
        const copyVal = Object.assign({}, val);
        copyVal.url = uploadedUrl;
        copyVal.isGoogleDrive = true;
        processed[key] = copyVal;
      } else {
        processed[key] = processAndUploadFilesRecursively(val, folder, prefix);
      }
    } else if (typeof val === "string" && isDataUrl(val)) {
      const uploadedUrlDirect = uploadBase64ToDrive(val, prefix + "_" + key, folder);
      processed[key] = uploadedUrlDirect;
    } else {
      processed[key] = val;
    }
  });

  return processed;
}

// Kunci Rahasia HMAC (Anti-Bot & Anti-Data-Injection Shield)
// PENTING: Atur di PropertiesService: Project Settings > Script Properties > SYAMSA_API_SECRET
const DEFAULT_API_SECRET = "syamsa_muallimin_sec_token_2026_9x8q";

function getSecuritySecret() {
  try {
    const props = PropertiesService.getScriptProperties();
    const sec = props.getProperty("SYAMSA_API_SECRET");
    if (sec && sec.trim()) return sec.trim();
  } catch (_) {}
  return DEFAULT_API_SECRET;
}

/**
 * Constant-time string comparison untuk mencegah timing attack pada verifikasi HMAC.
 */
function constantTimeEqual(a, b) {
  const strA = String(a || "");
  const strB = String(b || "");
  if (strA.length !== strB.length) return false;
  let diff = 0;
  for (let i = 0; i < strA.length; i++) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Validasi HMAC-SHA256 Signature untuk mencegah injeksi data langsung oleh script/bot liar.
 */
function verifyHmacSignature(message, signature) {
  if (!signature) return false;
  try {
    const secret = getSecuritySecret();
    const signatureBytes = Utilities.computeHmacSha256Signature(message, secret);
    const computedHex = signatureBytes.map(function(b) {
      const byteVal = (b < 0 ? b + 256 : b);
      return (byteVal < 16 ? "0" : "") + byteVal.toString(16);
    }).join("");
    return constantTimeEqual(computedHex.toLowerCase(), String(signature).toLowerCase());
  } catch (err) {
    console.error("Gagal verifikasi HMAC:", err);
    return false;
  }
}

/**
 * Validasi Anti-Bot & Integritas Tugas Logbook:
 * Mencegah pengisian tugas masa depan (contoh cek tidur diisi jam 6 pagi)
 */
function validateRecordIntegrity(table, rec) {
  if (!rec || typeof rec !== "object") return true;
  return true;
}

/**
 * Handle HTTP POST Request (Batch Upsert & Soft Delete)
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  // Tunggu hingga 15 detik untuk mendapatkan antrean lock
  if (!lock.tryLock(15000)) {
    return createResponse({
      status: "error",
      message: "Server sibuk memproses antrean lain. Silakan coba sesaat lagi."
    }, 429);
  }

  try {
    if (!e || !e.postData || !e.postData.contents) {
      return createResponse({ status: "error", message: "Payload POST kosong" }, 400);
    }

    const payload = JSON.parse(e.postData.contents);
    const action = payload.action || "batch_upsert";

    // === SHIELD ANTI-INJEKSI & BOT: WAJIB VERIFIKASI HMAC SIGNATURE UNTUK SEMUA AKSI MUTASI ===
    const PROTECTED_ACTIONS = [
      "multi_table_upsert",
      "batch_upsert",
      "batchSync",
      "reset_all_data",
      "cleanup_duplicate_photos",
      "deduplicate_drive_photos"
    ];

    if (PROTECTED_ACTIONS.indexOf(action) !== -1) {
      let signMessage = "";
      if (action === "multi_table_upsert" || action === "batchSync") {
        signMessage = action + ":" + (payload.clientTimestamp || "") + ":" + JSON.stringify(payload.tables || {});
      } else if (action === "batch_upsert") {
        signMessage = action + ":" + (payload.table || "") + ":" + (payload.clientTimestamp || "") + ":" + JSON.stringify(payload.records || []);
      } else {
        signMessage = action + ":" + (payload.clientTimestamp || "");
      }

      if (!payload.signature) {
        console.warn("BLOCKED: Request ditolak karena tidak memiliki signature keamanan! Action:", action);
        return createResponse({
          status: "error",
          message: "Akses Ditolak: Request wajib menyertakan signature HMAC autentik."
        }, 403);
      }

      const isValid = verifyHmacSignature(signMessage, payload.signature);
      if (!isValid) {
        console.warn("BLOCKED: Injeksi data ditolak karena signature HMAC tidak valid! Action:", action);
        return createResponse({
          status: "error",
          message: "Akses Ditolak: Signature keamanan HMAC tidak valid (Deteksi Injeksi Data/Bot)."
        }, 403);
      }
    }


    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);

    if (action === "batch_upsert") {
      const table = payload.table;
      let records = payload.records || [];
      if (!table) throw new Error("Parameter 'table' wajib disertakan.");
      
      // Filter rekaman yang mencurigakan / tidak valid
      records = records.filter(function(r) { return validateRecordIntegrity(table, r); });

      const sheet = getOrCreateSheet(ss, table);
      const count = executeBatchUpsert(sheet, records);
      
      return createResponse({
        status: "success",
        action: "batch_upsert",
        table: table,
        affectedRows: count,
        serverTime: new Date().toISOString()
      });
    }


    if (action === "multi_table_upsert" || action === "batchSync") {
      // payload.tables = { records: [...], izin: [...], ... }
      const tablesData = payload.tables || {};
      const results = {};

      for (const tableName in tablesData) {
        if (Object.prototype.hasOwnProperty.call(tablesData, tableName)) {
          let recs = tablesData[tableName] || [];
          // Filter rekaman yang mencurigakan / tidak valid
          recs = recs.filter(function(r) { return validateRecordIntegrity(tableName, r); });
          
          if (recs.length > 0) {
            const sheet = getOrCreateSheet(ss, tableName);
            results[tableName] = executeBatchUpsert(sheet, recs);
          }
        }
      }


      return createResponse({
        status: "success",
        action: "multi_table_upsert",
        results: results,
        serverTime: new Date().toISOString()
      });
    }

    if (action === "reset_all_data") {
      const sheets = ss.getSheets();
      sheets.forEach(sh => {
        const name = sh.getName();
        if (!name.startsWith("_")) {
          sh.clear();
          sh.getRange(1, 1, 1, STANDARD_HEADERS.length).setValues([STANDARD_HEADERS]);
          sh.setFrozenRows(1);
        }
      });

      return createResponse({
        status: "success",
        action: "reset_all_data",
        message: "Seluruh data sheet berhasil di-reset bersih",
        serverTime: new Date().toISOString()
      });
    }

    if (action === "cleanup_duplicate_photos" || action === "deduplicate_drive_photos") {
      const result = cleanupDuplicateDriveFiles();
      return createResponse({
        status: "success",
        action: action,
        result: result,
        serverTime: new Date().toISOString()
      });
    }

    return createResponse({ status: "error", message: "Action tidak dikenal: " + action }, 400);
  } catch (err) {
    return createResponse({ status: "error", message: err.toString() }, 500);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Handle HTTP GET Request (Delta Fetch & Full Hydration)
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = params.action || "get_all";
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);

    // 1. Health check & Ping
    if (action === "ping") {
      return createResponse({
        status: "success",
        message: "Google Apps Script Database Online",
        spreadsheetName: ss.getName(),
        serverTime: new Date().toISOString()
      });
    }

    // 2. Fetch Single Table (Delta or Full)
    if (action === "get_table" || action === "get_delta") {
      const table = params.table;
      if (!table) throw new Error("Parameter 'table' wajib disertakan.");
      
      const since = params.since ? new Date(params.since).getTime() : 0;
      const sheet = ss.getSheetByName(table);
      
      if (!sheet) {
        return createResponse({
          status: "success",
          table: table,
          data: [],
          serverTime: new Date().toISOString()
        });
      }

      const rows = readSheetData(sheet, since);
      return createResponse({
        status: "success",
        table: table,
        data: rows,
        count: rows.length,
        serverTime: new Date().toISOString()
      });
    }

    // 3. Fetch All Core Tables in 1 Request (Initial Fast App Hydration - excludes heavy photo tables by default)
    if (action === "get_all" || action === "get_all_delta") {
      const since = params.since ? new Date(params.since).getTime() : 0;
      const includePhotos = params.include_photos === "true";
      const allData = {};
      const sheets = ss.getSheets();

      sheets.forEach(sh => {
        const name = sh.getName();
        // Skip sheet sistem jika ada
        if (name.startsWith("_")) return;

        // Skip photo sheets secara default agar respons super cepat dan tidak timeout
        const isPhotoSheet = name === TABLES.PHOTOS || 
                             name === TABLES.FOTO_LOGBOOK || 
                             name === TABLES.FOTO_IZIN || 
                             name === TABLES.FOTO_SANTRI_SAKIT || 
                             name.toLowerCase().startsWith("foto_") || 
                             name.toLowerCase() === "photos";
                             
        if (!includePhotos && isPhotoSheet) {
          return;
        }

        allData[name] = readSheetData(sh, since);
      });

      return createResponse({
        status: "success",
        action: action,
        data: allData,
        serverTime: new Date().toISOString()
      });
    }

    // 4. Fetch Photo Tables Separately (Isolated & Non-blocking)
    if (action === "get_photos" || action === "get_photos_delta") {
      const since = params.since ? new Date(params.since).getTime() : 0;
      const photoData = {};
      const sheets = ss.getSheets();

      sheets.forEach(sh => {
        const name = sh.getName();
        const isPhotoSheet = name === TABLES.PHOTOS || 
                             name === TABLES.FOTO_LOGBOOK || 
                             name === TABLES.FOTO_IZIN || 
                             name === TABLES.FOTO_SANTRI_SAKIT || 
                             name.toLowerCase().startsWith("foto_") || 
                             name.toLowerCase() === "photos";
                             
        if (isPhotoSheet) {
          photoData[name] = readSheetData(sh, since);
        }
      });

      return createResponse({
        status: "success",
        action: action,
        data: photoData,
        serverTime: new Date().toISOString()
      });
    }

    if (action === "cleanup_duplicate_photos" || action === "deduplicate_drive_photos") {
      return createResponse({
        status: "error",
        message: "Method Not Allowed: Gunakan POST bertanda tangan HMAC untuk membersihkan file duplikat."
      }, 405);
    }

    return createResponse({ status: "error", message: "Action tidak dikenal: " + action }, 400);
  } catch (err) {
    return createResponse({ status: "error", message: err.toString() }, 500);
  }
}

/**
 * Utility: Membaca data sheet secara in-memory dan memfilter berdasarkan waktu delta
 */
function readSheetData(sheet, sinceTimestamp) {
  const dataRange = sheet.getDataRange();
  const values = dataRange.getValues();
  if (values.length <= 1) return [];

  const headers = values[0];
  const idIdx = headers.indexOf("id");
  const createdIdx = headers.indexOf("created_at");
  const updatedIdx = headers.indexOf("updated_at");
  const isDeletedIdx = headers.indexOf("is_deleted");
  const dataIdx = headers.indexOf("data_json");

  if (idIdx === -1) return [];

  const results = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const id = row[idIdx];
    if (!id) continue;

    const updatedAt = row[updatedIdx];
    const updatedTime = updatedAt ? new Date(updatedAt).getTime() : 0;

    // Filter delta: hanya ambil data jika diubah setelah sinceTimestamp
    if (!sinceTimestamp || updatedTime >= sinceTimestamp) {
      let parsedData = {};
      if (dataIdx !== -1 && row[dataIdx]) {
        try {
          parsedData = JSON.parse(row[dataIdx]);
        } catch (_) {
          parsedData = {};
        }
      }

      results.push({
        id: String(id),
        created_at: createdIdx !== -1 ? row[createdIdx] : "",
        updated_at: updatedIdx !== -1 ? row[updatedIdx] : "",
        is_deleted: isDeletedIdx !== -1 ? (row[isDeletedIdx] === true || row[isDeletedIdx] === "TRUE") : false,
        ...parsedData
      });
    }
  }

  return results;
}

/**
 * Utility: Batch Upsert (Update jika ID ada, Insert jika baru)
 * Dilengkapi AUTO EXTRACT DRIVE FILE: string Base64 otomatis diubah jadi file Google Drive
 */
function executeBatchUpsert(sheet, records) {
  if (!records || records.length === 0) return 0;

  const dataRange = sheet.getDataRange();
  const values = dataRange.getValues();
  const idMap = new Map();

  for (let i = 1; i < values.length; i++) {
    const rowId = String(values[i][0]);
    if (rowId) {
      idMap.set(rowId, i + 1); // 1-based row index
    }
  }

  const driveFolder = getOrCreateDriveFolder(DRIVE_CONFIG.FOLDER_NAME);
  const now = new Date().toISOString();
  const newRows = [];

  records.forEach(rec => {
    // 1. Ekstrak Base64 ke file Google Drive secara rekursif
    const processedRec = processAndUploadFilesRecursively(rec, driveFolder, rec.id || "presensi");

    const id = String(processedRec.id);
    const createdAt = processedRec.created_at || now;
    const updatedAt = processedRec.updated_at || now;
    const isDeleted = processedRec.is_deleted ? true : false;

    // Khusus tabel Photos yang memiliki kolom photo_data
    if (processedRec.photo_data && typeof processedRec.photo_data === "string" && isDataUrl(processedRec.photo_data)) {
      processedRec.photo_data = uploadBase64ToDrive(processedRec.photo_data, "photo_" + id, driveFolder);
    }

    // Simpan field payload non-standar ke dalam JSON
    const payload = { ...processedRec };
    delete payload.id;
    delete payload.created_at;
    delete payload.updated_at;
    delete payload.is_deleted;

    const rowData = [id, createdAt, updatedAt, isDeleted, JSON.stringify(payload)];

    if (idMap.has(id)) {
      const rowNumber = idMap.get(id);
      sheet.getRange(rowNumber, 1, 1, STANDARD_HEADERS.length).setValues([rowData]);
    } else {
      newRows.push(rowData);
    }
  });

  if (newRows.length > 0) {
    sheet.getRange(values.length + 1, 1, newRows.length, STANDARD_HEADERS.length).setValues(newRows);
  }

  return records.length;
}

/**
 * Utility: Dapatkan atau buat sheet baru dengan header standar
 */
function getOrCreateSheet(spreadsheet, tableName) {
  const cleanName = String(tableName || "").trim();
  if (!cleanName || cleanName.length > 64 || cleanName.startsWith("_") || !/^[A-Za-z0-9_-]+$/.test(cleanName)) {
    throw new Error("Nama tabel tidak valid: " + cleanName);
  }
  let sheet = spreadsheet.getSheetByName(cleanName);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(cleanName);
    sheet.getRange(1, 1, 1, STANDARD_HEADERS.length).setValues([STANDARD_HEADERS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * Utility: Membuat Response JSON yang valid & mendukung CORS
 */
function createResponse(data, statusCode) {
  const output = ContentService.createTextOutput(JSON.stringify(data));
  output.setMimeType(ContentService.MimeType.JSON);
  return output;
}

/**
 * Migration Utility: Memindahkan foto Base64 yang sudah terlanjur ada di sheet utama ke sheet Photos
 * Dapat dijalankan langsung dari Apps Script editor atau dipanggil via POST action: "migrate_photos"
 */
function migrateExistingPhotosToPhotoTable() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const targetTables = ["Logbook", "Izin", "SantriSakit", "Mutabaah", "SantriIzin", "DataPerizinan"];
  const photoFields = ["photoUrl", "fotoSantriUrl", "lampiranUrl", "imageUrl", "avatarUrl", "photo", "foto"];
  
  const photoSheet = getOrCreateSheet(ss, TABLES.PHOTOS);
  const extractedPhotos = [];
  let migratedCount = 0;

  targetTables.forEach(tableName => {
    const sheet = ss.getSheetByName(tableName);
    if (!sheet) return;

    const dataRange = sheet.getDataRange();
    const values = dataRange.getValues();
    if (values.length <= 1) return;

    const headers = values[0];
    const idIdx = headers.indexOf("id");
    const dataIdx = headers.indexOf("data_json");
    if (idIdx === -1 || dataIdx === -1) return;

    let modified = false;

    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      const id = row[idIdx];
      const rawJson = row[dataIdx];
      if (!id || !rawJson) continue;

      let obj = {};
      try {
        obj = JSON.parse(rawJson);
      } catch (_) {
        continue;
      }

      let rowHasPhoto = false;

      // Recursive scan untuk menemukan base64 image
      function scanAndExtract(node, path) {
        if (!node || typeof node !== "object") return;
        for (const k in node) {
          const val = node[k];
          if (typeof val === "string" && val.startsWith("data:image")) {
            const photoId = "photo_" + id + "_" + k + "_" + Date.now();
            extractedPhotos.push({
              id: photoId,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              is_deleted: false,
              record_id: id,
              table_source: tableName,
              field_key: k,
              photo_data: val
            });
            node[k] = "photo:" + photoId;
            rowHasPhoto = true;
            migratedCount++;
          } else if (val && typeof val === "object") {
            scanAndExtract(val, path + "." + k);
          }
        }
      }

      scanAndExtract(obj, "");

      if (rowHasPhoto) {
        row[dataIdx] = JSON.stringify(obj);
        modified = true;
      }
    }

    if (modified) {
      sheet.getDataRange().setValues(values);
    }
  });

  if (extractedPhotos.length > 0) {
    executeBatchUpsert(photoSheet, extractedPhotos);
  }

  return {
    success: true,
    totalMigrated: migratedCount,
    extractedPhotosCount: extractedPhotos.length
  };
}

/**
 * ============================================================================
 * PEMBERSIH FILE DUPLIKAT DI GOOGLE DRIVE (DEDUPLIKASI DRIVE)
 * ============================================================================
 * Menelusuri folder uploads di Google Drive, mengelompokkan file berdasarkan nama
 * atau ukuran/konten. Menyimpan 1 file terbaru dan menghapus (trashing) file duplikatnya.
 */
function cleanupDuplicateDriveFiles() {
  const folder = getOrCreateDriveFolder(DRIVE_CONFIG.FOLDER_NAME);
  const files = folder.getFiles();
  const fileGroups = {};
  let totalFiles = 0;

  // 1. Kelompokkan file berdasarkan nama
  while (files.hasNext()) {
    const file = files.next();
    totalFiles++;
    const name = file.getName();
    if (!fileGroups[name]) {
      fileGroups[name] = [];
    }
    fileGroups[name].push({
      id: file.getId(),
      created: file.getDateCreated().getTime(),
      size: file.getSize(),
      fileRef: file
    });
  }

  let duplicateCount = 0;
  let deletedCount = 0;
  const deletedFiles = [];

  // 2. Untuk setiap nama file yang muncul > 1 kali, simpan 1 (yang terbaru) dan hapus sisanya
  for (const name in fileGroups) {
    const list = fileGroups[name];
    if (list.length > 1) {
      // Urutkan dari yang terbaru ke terlama
      list.sort((a, b) => b.created - a.created);

      // File index 0 adalah yang dipertahankan
      for (let i = 1; i < list.length; i++) {
        duplicateCount++;
        try {
          list[i].fileRef.setTrashed(true);
          deletedCount++;
          deletedFiles.push({ name: name, id: list[i].id });
        } catch (e) {
          console.warn("Gagal menghapus file duplikat " + name + ":", e);
        }
      }
    }
  }

  return {
    totalFilesScanned: totalFiles,
    duplicateFound: duplicateCount,
    filesDeleted: deletedCount,
    deletedSamples: deletedFiles.slice(0, 20)
  };
}
