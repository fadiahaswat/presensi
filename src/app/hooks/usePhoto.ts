/**
 * usePhoto - Lazy loading hook for photos
 *
 * Usage:
 * const { photo, loading, error } = usePhoto(recordId, photoField, photoData);
 *
 * Performance optimizations:
 * - Smart cache lookup
 * - Async caching
 * - Batch operations
 */

import { useState, useEffect, useRef } from 'react';

interface UsePhotoResult {
  photo: string | null;
  loading: boolean;
  error: string | null;
}

/**
 * Hook for lazy loading a photo
 * @param recordId - Unique ID of the record
 * @param photoField - Field name containing the photo
 * @param initialPhoto - Photo data if already available (from record)
 */
export function usePhoto(
  recordId: string | null,
  photoField: string,
  initialPhoto: string | null | undefined
): UsePhotoResult {
  const isDisplayable = (url: string | null | undefined): boolean => {
    return Boolean(
      url &&
      !url.startsWith('photo:') &&
      !url.startsWith('[PHOTO_REF:') &&
      (url.startsWith('data:image') || url.startsWith('blob:') || url.startsWith('http') || url.startsWith('/'))
    );
  };

  const [photo, setPhoto] = useState<string | null>(isDisplayable(initialPhoto) ? (initialPhoto || null) : null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cacheKeyRef = useRef<string | null>(null);
  const isProcessedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!recordId) {
      setPhoto(isDisplayable(initialPhoto) ? (initialPhoto || null) : null);
      return;
    }

    const cacheKey = `${recordId}_${photoField}`;

    // Already processed this cache key
    if (isProcessedRef.current.has(cacheKey)) {
      return;
    }

    // Already have inline photo - cache it for next time
    if (photo && photo.startsWith('data:image') && photo.length > 1000) {
      isProcessedRef.current.add(cacheKey);
      cachePhotoAsync(recordId, photoField, photo);
      return;
    }

    // Try to get from cache
    isProcessedRef.current.add(cacheKey);
    setLoading(true);
    getCachedPhoto(recordId, photoField, initialPhoto)
      .then(cached => {
        if (cached) {
          setPhoto(cached);
        } else if (initialPhoto && (initialPhoto.startsWith('data:image') || initialPhoto.startsWith('http'))) {
          // No cached version, use initial only if valid image URL
          setPhoto(initialPhoto);
        } else {
          setPhoto(null);
        }
        setLoading(false);
      })
      .catch(() => {
        setError('Failed to load photo');
        setLoading(false);
      });
  }, [recordId, photoField, initialPhoto]);

  return { photo, loading, error };
}

/**
 * Get photo from cache (memory or IndexedDB)
 */
async function getCachedPhoto(recordId: string, photoField: string, initialPhoto?: string | null): Promise<string | null> {
  const cacheKey = `${recordId}_${photoField}`;

  try {
    const { getPhoto, getPhotoByPrefix } = await import('../utils/photoCacheService');

    // If initialPhoto is a reference (photo: or [PHOTO_REF:]), extract and lookup photo ID first
    if (initialPhoto && (initialPhoto.startsWith('photo:') || initialPhoto.startsWith('[PHOTO_REF:'))) {
      const refId = initialPhoto.replace(/^photo:/, '').replace(/^\[PHOTO_REF:/, '').replace(/\]$/, '').trim();
      if (refId) {
        const cachedRef = await getPhoto(refId);
        if (cachedRef?.data) return cachedRef.data;
      }
    }

    // Try candidate cache keys
    const candidateKeys = [
      cacheKey,
      `photo_logbook_${cacheKey}`,
      `logbook_${cacheKey}`,
      `photo_${cacheKey}`,
    ];

    for (const key of candidateKeys) {
      const cached = await getPhoto(key);
      if (cached?.data) {
        return cached.data;
      }
    }

    // Try prefix match for inline data URLs
    if (cacheKey.startsWith('data:')) {
      const prefixMatch = await getPhotoByPrefix(cacheKey.substring(0, Math.min(50, cacheKey.length)));
      if (prefixMatch?.data) {
        return prefixMatch.data;
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Cache photo asynchronously (non-blocking)
 */
async function cachePhotoAsync(recordId: string, photoField: string, data: string): Promise<void> {
  const cacheKey = `${recordId}_${photoField}`;

  try {
    const { setPhoto } = await import('../utils/photoCacheService');
    await setPhoto(cacheKey, data);
  } catch {
    // Silent fail
  }
}

/**
 * Batch cache multiple photos
 */
export async function cachePhotosBatch(
  items: Array<{ id: string; photoField: string; photoData: string }>
): Promise<void> {
  try {
    const { setPhotosBatch } = await import('../utils/photoCacheService');

    const photos = items
      .filter(item => item.photoData && item.photoData.startsWith('data:image'))
      .map(item => ({
        id: `${item.id}_${item.photoField}`,
        data: item.photoData
      }));

    if (photos.length > 0) {
      await setPhotosBatch(photos);
    }
  } catch {
    // Silent fail
  }
}

/**
 * Hook for batch loading photos (e.g., for a gallery)
 */
export function usePhotoBatch(
  items: Array<{ id: string; photoField: string; initialPhoto?: string | null }>
): Map<string, string> {
  const [photos, setPhotos] = useState<Map<string, string>>(() => {
    const map = new Map<string, string>();
    for (const item of items) {
      if (item.initialPhoto) {
        map.set(item.id, item.initialPhoto);
      }
    }
    return map;
  });

  useEffect(() => {
    // Prefetch and cache all photos in background
    const prefetch = async () => {
      const photosToCache = items.filter(
        item => item.initialPhoto && item.initialPhoto.startsWith('data:image')
      );

      if (photosToCache.length > 0) {
        await cachePhotosBatch(photosToCache.map(item => ({
          id: item.id,
          photoField: item.photoField,
          photoData: item.initialPhoto!
        })));
      }
    };

    prefetch();
  }, [items]);

  return photos;
}
