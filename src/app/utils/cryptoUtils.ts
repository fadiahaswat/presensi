// Encryption utilities for LocalStorage
import { STORAGE_ENCRYPTION_KEY } from "../config/envConfig";

// Simple XOR-based encryption with Base64 encoding
// For production, consider using Web Crypto API with AES-GCM

function getKey(): string {
  return STORAGE_ENCRYPTION_KEY;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    throw new Error("Invalid hex payload");
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

function xorBytes(data: Uint8Array, keyBytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i++) {
    out[i] = data[i] ^ keyBytes[i % keyBytes.length];
  }
  return out;
}

// Encrypt data before storing in LocalStorage (UTF-8 safe for emojis, Arabic, and special characters)
export function encryptData(data: string): string {
  const enc = new TextEncoder();
  const keyBytes = enc.encode(getKey());
  const dataBytes = enc.encode(data);
  const encrypted = xorBytes(dataBytes, keyBytes);
  return bytesToHex(encrypted);
}

// Decrypt data from LocalStorage
export function decryptData(encryptedData: string): string {
  try {
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    const keyBytes = enc.encode(getKey());
    const encryptedBytes = hexToBytes(encryptedData);
    const decryptedBytes = xorBytes(encryptedBytes, keyBytes);
    return dec.decode(decryptedBytes);
  } catch {
    console.error("Decryption failed - data may be corrupted or tampered");
    return "";
  }
}

// Secure LocalStorage wrapper
export const secureStorage = {
  setItem(key: string, value: unknown): void {
    try {
      const jsonString = JSON.stringify(value);
      const encrypted = encryptData(jsonString);
      localStorage.setItem(key, encrypted);
    } catch (e) {
      console.error(`Failed to encrypt and save ${key}:`, e);
    }
  },

  getItem<T>(key: string, defaultValue: T): T {
    try {
      const encrypted = localStorage.getItem(key);
      if (!encrypted) return defaultValue;
      const decrypted = decryptData(encrypted);
      if (!decrypted) return defaultValue;
      const parsed = JSON.parse(decrypted);
      return parsed as T;
    } catch (e) {
      console.error(`Failed to decrypt ${key}:`, e);
      return defaultValue;
    }
  },

  removeItem(key: string): void {
    localStorage.removeItem(key);
  },

  clear(): void {
    localStorage.clear();
  },
};

/**
 * Generate HMAC-SHA256 signature using Web Crypto API.
 * Digunakan untuk menandatangani payload request ke Google Apps Script
 * agar script/bot liar di luar aplikasi tidak bisa melakukan injeksi data.
 */
export async function generateHmacSha256(message: string, secretKey: string): Promise<string> {
  try {
    const enc = new TextEncoder();
    const keyData = enc.encode(secretKey);
    const cryptoKey = await window.crypto.subtle.importKey(
      "raw",
      keyData,
      { name: "HMAC", hash: { name: "SHA-256" } },
      false,
      ["sign"]
    );
    const signature = await window.crypto.subtle.sign("HMAC", cryptoKey, enc.encode(message));
    const hashArray = Array.from(new Uint8Array(signature));
    return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch (err) {
    console.error("[cryptoUtils] Failed to generate HMAC signature:", err);
    return "";
  }
}

