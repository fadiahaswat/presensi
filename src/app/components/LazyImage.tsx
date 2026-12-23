/**
 * LazyImage - High Performance Lazy Loading Image Component
 * Uses Intersection Observer for efficient viewport-based loading
 * Supports thumbnails with progressive loading
 *
 * FIXED v2: Better photo resolution using sync service
 *
 * Performance optimizations:
 * - Flexible cache key matching
 * - Progressive thumbnail → full image loading
 * - IndexedDB + Memory cache
 * - Efficient state management
 * - Memory leak prevention
 */

import React, { useState, useEffect, useRef, useCallback, memo } from "react";
import { getPhoto, setPhoto, formatDriveImageUrl, getFallbackDriveImageUrl } from "../utils/photoCacheService";
import { googleSyncService } from "../utils/googleSyncService";

interface LazyImageProps {
  /** Image source URL or base64 data */
  src: string;
  /** Alternative text */
  alt: string;
  /** CSS class name */
  className?: string;
  /** Thumbnail URL for progressive loading (optional) */
  thumbnail?: string;
  /** Placeholder element while loading */
  placeholder?: React.ReactNode;
  /** Fallback image on error */
  fallbackSrc?: string;
  /** Callback when image starts loading */
  onLoadStart?: () => void;
  /** Callback when image finishes loading */
  onLoadComplete?: () => void;
  /** Callback on error */
  onError?: (error: string) => void;
  /** Whether to use cached version first */
  useCache?: boolean;
  /** Image aspect ratio (e.g., "16/9", "1/1") for preventing layout shift */
  aspectRatio?: string;
  /** Style object */
  style?: React.CSSProperties;
  /** Additional wrapper style */
  wrapperStyle?: React.CSSProperties;
  /** Preload the image (start loading immediately) */
  preload?: boolean;
  /** Unique ID for this photo (for caching) */
  cacheId?: string;
  /** Record ID for photo resolution */
  recordId?: string;
  /** Field name for photo resolution */
  photoField?: string;
  /** Table name for photo resolution */
  tableName?: string;
}

interface ImageState {
  loaded: boolean;
  error: boolean;
  currentSrc: string | null;
}

/**
 * Check if a string is a valid displayable image src (never photo: schemes)
 */
export function isValidImageSrc(data: unknown): data is string {
  if (!data || typeof data !== 'string') return false;
  if (data.startsWith('photo:') || data.startsWith('[PHOTO_REF:')) return false;
  return Boolean(
    data.startsWith('data:image/') ||
    data.startsWith('blob:') ||
    data.startsWith('http://') ||
    data.startsWith('https://') ||
    data.startsWith('/') ||
    data.startsWith('./')
  );
}

/**
 * High-performance lazy image with:
 * - Intersection Observer for viewport detection
 * - Progressive loading (thumbnail → full)
 * - Memory + IndexedDB caching
 * - Placeholder for CLS prevention
 */
export const LazyImage = memo(function LazyImage({
  src,
  alt,
  className = "",
  thumbnail,
  placeholder,
  fallbackSrc,
  onLoadStart,
  onLoadComplete,
  onError,
  useCache = true,
  aspectRatio,
  style,
  wrapperStyle,
  preload = false,
  cacheId,
  recordId,
  photoField,
  tableName,
}: LazyImageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const observerRef = useRef<IntersectionObserver | null>(null);
  // Check if photo data is a valid displayable image URL (never photo: schemes)
  const isValidPhoto = useCallback((data: unknown): data is string => {
    if (!data || typeof data !== 'string') return false;
    if (data.startsWith('photo:') || data.startsWith('[PHOTO_REF:')) return false;
    return Boolean(
      data.startsWith('data:image/') ||
      data.startsWith('blob:') ||
      data.startsWith('http://') ||
      data.startsWith('https://') ||
      data.startsWith('/') ||
      data.startsWith('./')
    );
  }, []);

  const isDriveUrl = typeof src === 'string' && (src.includes('drive.google.com') || src.includes('googleusercontent.com'));
  const normalizedDirectSrc = isDriveUrl ? formatDriveImageUrl(src) : src;
  const isDirectImage = Boolean(src && isValidPhoto(src));

  const [state, setState] = useState<ImageState>(() => ({
    loaded: isDirectImage,
    error: false,
    currentSrc: isDirectImage && typeof normalizedDirectSrc === 'string' ? normalizedDirectSrc : null,
  }));

  const [isInView, setIsInView] = useState(preload || isDirectImage);
  const [resolvedPhoto, setResolvedPhoto] = useState<string | null>(isDirectImage && typeof normalizedDirectSrc === 'string' ? normalizedDirectSrc : null);

  // Load image from cache or network
  const loadImage = useCallback(async (imageSrc: string) => {
    if (!imageSrc) return;

    onLoadStart?.();

    // If inline base64 or blob, use directly (fastest path)
    if (isValidPhoto(imageSrc) && (imageSrc.startsWith('data:') || imageSrc.startsWith('blob:'))) {
      setState({
        loaded: true,
        error: false,
        currentSrc: imageSrc,
      });
      onLoadComplete?.();

      // Cache it for next time using cacheId if provided
      if (useCache && cacheId && imageSrc.startsWith('data:')) {
        setPhoto(cacheId, imageSrc).catch(() => {});
      }
      return;
    }

    // If URL, load directly
    if (isValidPhoto(imageSrc) && (imageSrc.startsWith('http') || imageSrc.startsWith('/'))) {
      const directSrc = formatDriveImageUrl(imageSrc);
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        setState({
          loaded: true,
          error: false,
          currentSrc: directSrc,
        });
        onLoadComplete?.();
      };
      img.onerror = () => {
        // Coba fallback URL Google Drive jika primary (lh3.googleusercontent.com) gagal
        const fallbackUrl = getFallbackDriveImageUrl(imageSrc);
        if (fallbackUrl && fallbackUrl !== directSrc) {
          const fallbackImg = new Image();
          fallbackImg.referrerPolicy = 'no-referrer';
          fallbackImg.onload = () => {
            setState({
              loaded: true,
              error: false,
              currentSrc: fallbackUrl,
            });
            onLoadComplete?.();
          };
          fallbackImg.onerror = () => {
            // Coba original URL apa adanya jika kedua format CDN di atas gagal
            if (imageSrc !== directSrc && imageSrc !== fallbackUrl) {
              const origImg = new Image();
              origImg.referrerPolicy = 'no-referrer';
              origImg.onload = () => {
                setState({
                  loaded: true,
                  error: false,
                  currentSrc: imageSrc,
                });
                onLoadComplete?.();
              };
              origImg.onerror = () => {
                setState({
                  loaded: false,
                  error: true,
                  currentSrc: null,
                });
                onError?.(`Failed to load: ${imageSrc}`);
              };
              origImg.src = imageSrc;
              return;
            }

            setState({
              loaded: false,
              error: true,
              currentSrc: null,
            });
            onError?.(`Failed to load: ${imageSrc}`);
          };
          fallbackImg.src = fallbackUrl;
          return;
        }

        setState({
          loaded: false,
          error: true,
          currentSrc: null,
        });
        onError?.(`Failed to load: ${imageSrc}`);
      };
      img.src = directSrc;
      return;
    }

    // Try cache first with flexible key matching
    if (useCache) {
      try {
        // Strategy 1: Use cacheId if provided
        if (cacheId) {
          const cached = await getPhoto(cacheId);
          if (cached?.data && isValidPhoto(cached.data)) {
            setState({
              loaded: true,
              error: false,
              currentSrc: cached.data,
            });
            onLoadComplete?.();
            return;
          }
        }

        // Strategy 2: For photo: or [PHOTO_REF:] format, extract and lookup
        if (imageSrc.startsWith('photo:') || imageSrc.startsWith('[PHOTO_REF:')) {
          const photoId = imageSrc.replace(/^photo:/, '').replace(/^\[PHOTO_REF:/, '').replace(/\]$/, '').trim();
          if (photoId) {
            const candidates = [
              photoId,
              photoId.startsWith('photo_') ? photoId.replace(/^photo_/, '') : `photo_${photoId}`,
              ...(recordId && photoField ? [
                `${recordId}_${photoField}`,
                `photo_${recordId}_${photoField}`,
                tableName ? `${tableName.toLowerCase()}_${recordId}_${photoField}` : '',
                tableName ? `photo_${tableName.toLowerCase()}_${recordId}_${photoField}` : '',
              ] : [])
            ].filter(Boolean);

            for (const cand of candidates) {
              const cached = await getPhoto(cand);
              if (cached?.data && isValidPhoto(cached.data)) {
                setState({
                  loaded: true,
                  error: false,
                  currentSrc: cached.data,
                });
                onLoadComplete?.();
                return;
              }
            }
          }
        }

        // Strategy 3: Direct key lookup using src as key
        const cached = await getPhoto(imageSrc);
        if (cached?.data && isValidPhoto(cached.data)) {
          setState({
            loaded: true,
            error: false,
            currentSrc: cached.data,
          });
          onLoadComplete?.();
          return;
        }
      } catch (_) {
        // Cache miss or error, continue
      }
    }

    // If we reach here, no cached version found
    // For photo refs, show placeholder/shimmer cleanly without throwing CSP violation
    if (imageSrc.startsWith('[PHOTO_REF:') || imageSrc.startsWith('photo:')) {
      setState({
        loaded: false,
        error: false,
        currentSrc: null,
      });
      return;
    }

    // Unknown format
    setState({
      loaded: false,
      error: true,
      currentSrc: null,
    });
    onError?.('Unknown image format');
  }, [useCache, cacheId, onLoadStart, onLoadComplete, onError, isValidPhoto, recordId, photoField, tableName]);

  // Synchronize when src changes - PRIORITIZE local cached Base64 / Drive URL when recordId exists
  useEffect(() => {
    let cancelled = false;

    // If recordId is provided, check if local device has the full offline Base64 or cached Drive photo first!
    if (recordId && photoField) {
      googleSyncService.getRecordPhoto(recordId, photoField, src || null, tableName)
        .then((resolved) => {
          if (cancelled) return;
          if (resolved && isValidPhoto(resolved)) {
            const formattedResolved = formatDriveImageUrl(resolved);
            setResolvedPhoto(formattedResolved);
            setState({ loaded: true, error: false, currentSrc: formattedResolved });
            return;
          }

          // If no local cached photo, fallback to direct src
          if (src && isValidPhoto(src)) {
            const formatted = formatDriveImageUrl(src);
            setState({
              loaded: true,
              error: false,
              currentSrc: formatted,
            });
            setResolvedPhoto(formatted);
          } else if (src && (src.startsWith('photo:') || src.startsWith('[PHOTO_REF:'))) {
            loadImage(src);
          } else {
            setResolvedPhoto(null);
          }
        })
        .catch(() => {
          if (cancelled) return;
          if (src && isValidPhoto(src)) {
            const formatted = formatDriveImageUrl(src);
            setState({ loaded: true, error: false, currentSrc: formatted });
            setResolvedPhoto(formatted);
          } else if (src && (src.startsWith('photo:') || src.startsWith('[PHOTO_REF:'))) {
            loadImage(src);
          } else {
            setResolvedPhoto(null);
          }
        });
      return () => {
        cancelled = true;
      };
    }

    if (src && isValidPhoto(src)) {
      const formatted = formatDriveImageUrl(src);
      setState({
        loaded: true,
        error: false,
        currentSrc: formatted,
      });
      setResolvedPhoto(formatted);
      return;
    }

    setResolvedPhoto(null);
    if (src && (src.startsWith('photo:') || src.startsWith('[PHOTO_REF:'))) {
      loadImage(src);
    }
  }, [recordId, photoField, tableName, src, isValidPhoto, loadImage]);

  // Auto re-check cache when background photos finish syncing
  useEffect(() => {
    const handlePhotosCached = () => {
      if (!state.loaded && src) {
        loadImage(src);
      }
    };
    window.addEventListener('presensi_photos_cached', handlePhotosCached);
    return () => window.removeEventListener('presensi_photos_cached', handlePhotosCached);
  }, [state.loaded, src, loadImage]);

  // Setup Intersection Observer for deferred / non-direct images
  useEffect(() => {
    if (preload || isDirectImage) return; // Already in view if preloading or direct

    const container = containerRef.current;
    if (!container) return;

    if (!("IntersectionObserver" in window)) {
      setIsInView(true);
      return;
    }

    observerRef.current = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsInView(true);
            observerRef.current?.unobserve(entry.target);
          }
        });
      },
      {
        rootMargin: "200px", // Generous margin for smooth scrolling
        threshold: 0,
      }
    );

    observerRef.current.observe(container);

    return () => {
      observerRef.current?.disconnect();
    };
  }, [preload, isDirectImage]);

  // Load when in view
  useEffect(() => {
    if (!isInView) return;

    // Use resolved photo (with full image from cache) if available
    const photoToLoad = resolvedPhoto || src;
    if (!photoToLoad) return;

    // Prioritize thumbnail if available and not yet showing full image
    if (thumbnail && !state.loaded) {
      // Load thumbnail first with cache check
      const loadThumbnail = async () => {
        try {
          // Check cache first
          const cachedThumb = await getPhoto(`thumb_${thumbnail}`);
          if (cachedThumb?.data) {
            setState((prev) => ({
              ...prev,
              currentSrc: cachedThumb.data,
            }));
          } else {
            setState((prev) => ({
              ...prev,
              currentSrc: thumbnail,
            }));
            // Cache the thumbnail for next time
            setPhoto(`thumb_${thumbnail}`, thumbnail).catch(() => {});
          }
        } catch (_) {
          setState((prev) => ({
            ...prev,
            currentSrc: thumbnail,
          }));
        }
      };
      loadThumbnail();
    }

    // Then load full image (use resolvedPhoto if it's full, otherwise use src)
    if (photoToLoad) {
      // If resolved photo is valid, use it directly
      if (isValidPhoto(photoToLoad)) {
        setState({
          loaded: true,
          error: false,
          currentSrc: photoToLoad,
        });
        onLoadComplete?.();
      } else {
        // Try to load full image
        loadImage(photoToLoad);
      }
    }
  }, [isInView, src, thumbnail, state.loaded, loadImage, resolvedPhoto]);

  // Generate placeholder with aspect ratio
  const aspectRatioStyle = aspectRatio
    ? { aspectRatio, width: "100%" }
    : {};

  return (
    <div
      ref={containerRef}
      style={{
        position: "relative",
        overflow: "hidden",
        backgroundColor: "#f1f5f9",
        ...aspectRatioStyle,
        ...wrapperStyle,
      }}
      className={className}
    >
      {/* Placeholder */}
      {!state.loaded && placeholder && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            ...style,
          }}
        >
          {placeholder}
        </div>
      )}

      {/* Skeleton shimmer while not loaded */}
      {!state.loaded && !placeholder && (
        <div
          className="animate-pulse bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 animate-shimmer"
          style={{
            position: "absolute",
            inset: 0,
          }}
        />
      )}

      {/* Actual image */}
      {state.loaded && state.currentSrc && isValidImageSrc(state.currentSrc) && (
        <img
          ref={imgRef}
          src={state.currentSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          className={className}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            ...style,
          }}
          loading="lazy"
          decoding="async"
          onError={(e) => {
            const current = state.currentSrc || "";
            const fallback = getFallbackDriveImageUrl(current);
            if (fallback && fallback !== current) {
              e.currentTarget.src = fallback;
            } else if (src && src !== current && isValidPhoto(src)) {
              e.currentTarget.src = src;
            } else {
              setState(prev => ({ ...prev, loaded: false, error: true, currentSrc: null }));
              onError?.(`Failed to render img: ${current}`);
            }
          }}
        />
      )}

      {/* Error state */}
      {state.error && !state.loaded && !placeholder && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#fee2e2",
            color: "#dc2626",
            fontSize: "0.75rem",
          }}
        >
          <span>⚠️ Gagal memuat</span>
        </div>
      )}
    </div>
  );
});

/**
 * Progressive Image - Loads thumbnail first, then full image
 * Perfect for galleries with many photos
 */
export const ProgressiveImage = memo(function ProgressiveImage({
  thumbnail,
  fullImage,
  alt,
  className = "",
  style,
}: {
  thumbnail?: string;
  fullImage?: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const [showFull, setShowFull] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (!("IntersectionObserver" in window)) {
      setIsInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsInView(true);
            observer.disconnect();
          }
        });
      },
      { rootMargin: "200px", threshold: 0 }
    );

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  // Upgrade to full image after thumbnail loads
  const handleThumbnailLoad = useCallback(() => {
    if (fullImage && isInView) {
      // Small delay for smooth transition
      setTimeout(() => setShowFull(true), 100);
    }
  }, [fullImage, isInView]);

  if (!thumbnail && !fullImage) {
    return (
      <div
        className={`bg-slate-200 ${className}`}
        style={{ minHeight: 100, ...style }}
      />
    );
  }

  return (
    <div ref={containerRef} className={className} style={style}>
      {/* Thumbnail - always shown first */}
      {thumbnail && (
        <img
          src={formatDriveImageUrl(thumbnail)}
          alt={alt}
          referrerPolicy="no-referrer"
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transition: "opacity 0.3s ease",
            opacity: showFull ? 0 : 1,
          }}
          loading="lazy"
          decoding="async"
          onLoad={handleThumbnailLoad}
        />
      )}

      {/* Full image - loads after */}
      {showFull && fullImage && (
        <img
          src={formatDriveImageUrl(fullImage)}
          alt={alt}
          referrerPolicy="no-referrer"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
          }}
          loading="lazy"
          decoding="async"
        />
      )}

      {/* Blur effect during transition */}
      {thumbnail && !showFull && (
        <div
          className="absolute inset-0 backdrop-blur-sm"
          style={{ opacity: 0.3 }}
        />
      )}
    </div>
  );
});

export default LazyImage;
