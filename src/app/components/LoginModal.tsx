import React, { useState, useEffect, useRef, useCallback } from "react";
import { X, ShieldAlert, ShieldCheck, CheckCircle2, RefreshCw } from "lucide-react";
import { motion, useReducedMotion, useIsPresent } from "motion/react";
import type { Variants } from "motion/react";
import syamsaLogomark from "../../assets/branding/Logomark.webp";
import { triggerHaptic } from "../utils/animations";

// Short, non-bouncy login transition. Keep the authenticated flow unchanged.
const loginMotion = (reduced: boolean) => {
  const enter = reduced ? 0 : 0.25;
  const leave = reduced ? 0 : 0.15;
  const backdrop: Variants = {
    initial: { opacity: reduced ? 1 : 0 },
    animate: { opacity: 1, transition: { duration: enter, ease: "easeOut" } },
    exit: { opacity: 0, transition: { duration: leave, ease: "easeIn" } },
  };
  const content: Variants = {
    initial: { opacity: reduced ? 1 : 0, y: reduced ? 0 : 8 },
    animate: { opacity: 1, y: 0, transition: { duration: enter, ease: [0.16, 1, 0.3, 1] } },
    exit: { opacity: 0, y: reduced ? 0 : 4, transition: { duration: leave, ease: [0.4, 0, 1, 1] } },
  };
  return { backdrop, content };
};

export type Role = "pamong" | "koordinator_musyrif" | "koordinator_gedung" | "musyrif" | "kaur_kis" | "wadir4";

export interface AuthUser { 
  id: string; 
  name: string; 
  email: string; 
  role: Role; 
  asrama?: string; 
  musyrifId?: string; 
  picture?: string; 
  phone?: string; 
}

export interface Musyrif {
  id: string;
  name: string;
  kelas: string;
  tingkat: string;
  asrama: string;
  kamar: string;
  pamong?: string;
  email?: string;
  phone?: string;
  photo?: string;
  picture?: string;
  avatar?: string;
  role?: Role;
}

const GOOGLE_CLIENT_ID = "336443539411-b7uv4udqqhbqpdmeuja54dhfsda4q7cm.apps.googleusercontent.com";

function parseJwt(token: string): { email?: string; name?: string; picture?: string } | null {
  try {
    const base64Url = token.split(".")[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split("")
        .map(c => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join("")
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    console.error("Gagal membaca Google JWT:", e);
    return null;
  }
}

function matchesEmail(emailField?: string | null, inputEmail?: string | null): boolean {
  if (!emailField || !inputEmail || typeof emailField !== "string" || typeof inputEmail !== "string") return false;
  const target = inputEmail.trim().toLowerCase();
  const list = emailField.toLowerCase().split(/[,;/\s]+/).filter(Boolean);
  return list.includes(target);
}

export interface LoginModalProps {
  onClose: () => void;
  onLogin: (u: AuthUser) => void;
  authUsers?: AuthUser[];
  musyrifList?: Musyrif[];
  musyrifSource?: Musyrif[];
  onInjectMaster?: () => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({ 
  onClose, 
  onLogin, 
  authUsers = [], 
  musyrifList = [],
  musyrifSource,
  onInjectMaster,
}) => {
  const reducedMotion = useReducedMotion();
  const isPresent = useIsPresent();
  const { backdrop, content } = loginMotion(Boolean(reducedMotion));
  const [errorMsg, setErrorMsg]     = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isGisLoaded, setIsGisLoaded] = useState(false);
  const [isInjecting, setIsInjecting] = useState(false);
  const [injectDone, setInjectDone] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement>(null);
  const gisInitializedRef = useRef(false);

  const handleInject = () => {
    if (!onInjectMaster || isInjecting) return;
    setIsInjecting(true);
    setInjectDone(false);
    try {
      onInjectMaster();
      setTimeout(() => {
        setIsInjecting(false);
        setInjectDone(true);
        setTimeout(() => setInjectDone(false), 3000);
      }, 1500);
    } catch {
      setIsInjecting(false);
    }
  };

  const ROLE_LABELS: Record<string, string> = {
    wadir4: "Wakil Direktur IV",
    kaur_kis: "Kaur KIS",
    koordinator_musyrif: "Koord. Musyrif",
    pamong: "Pamong Asrama",
    koordinator_gedung: "Koord. Asrama",
    musyrif: "Musyrif Asrama",
  };

  // Whitelist verification handler strictly from Google OAuth JWT
  const handleGoogleCredential = useCallback((inputEmail: string, googlePicture?: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const clean = (inputEmail || "").trim().toLowerCase();

    if (!clean) {
      setErrorMsg("Email akun Google tidak terdeteksi.");
      return;
    }

    // 1. Cek authUsers dulu
    const foundAuth = authUsers.find(u => matchesEmail(u.email, clean));
    if (foundAuth) {
      const userToLogin: AuthUser = {
        ...foundAuth,
        picture: googlePicture || foundAuth.picture,
      };
      setSuccessMsg(`Autentikasi Berhasil! Masuk sebagai ${foundAuth.name} (${ROLE_LABELS[foundAuth.role] || "Pengelola"})...`);
      setTimeout(() => {
        onLogin(userToLogin);
        onClose();
      }, 500);
      return;
    }

    // 2. Cek musyrif list
    const currentList = musyrifSource || musyrifList || [];
    const foundInList = currentList.find(m => matchesEmail(m.email, clean));
    if (foundInList) {
      const assignedRole: Role = (foundInList.role as Role) || "musyrif";
      const userToLogin: AuthUser = {
        id: foundInList.id,
        name: foundInList.name,
        email: clean,
        role: assignedRole,
        asrama: foundInList.asrama,
        musyrifId: foundInList.id,
        picture: googlePicture,
      };
      setSuccessMsg(`Autentikasi Berhasil! Masuk sebagai ${foundInList.name} (${ROLE_LABELS[assignedRole] || "Musyrif"})...`);
      setTimeout(() => {
        onLogin(userToLogin);
        onClose();
      }, 500);
      return;
    }

    // Rejected - Not in authorized Whitelist
    setErrorMsg(`Akses Ditolak: Akun Google "${inputEmail}" tidak terdaftar dalam database Musyrif maupun Pengelola.`);
  }, [onLogin, onClose, authUsers, musyrifList, musyrifSource]);

  const handleGoogleCredentialRef = useRef(handleGoogleCredential);
  handleGoogleCredentialRef.current = handleGoogleCredential;

  // Initialize official Google Identity Services
  useEffect(() => {
    let active = true;
    const initGis = () => {
      try {
        // @ts-ignore
        if (active && typeof window !== "undefined" && window.google?.accounts?.id && googleBtnRef.current && !gisInitializedRef.current) {
          gisInitializedRef.current = true;
          // @ts-ignore
          window.google.accounts.id.initialize({
            client_id: GOOGLE_CLIENT_ID,
            callback: (response: any) => {
              if (response?.credential) {
                const payload = parseJwt(response.credential);
                if (payload?.email) {
                  handleGoogleCredentialRef.current(payload.email, payload.picture);
                } else {
                  setErrorMsg("Gagal membaca profil akun Google.");
                }
              }
            },
            auto_select: false,
          });

          if (googleBtnRef.current) {
            googleBtnRef.current.innerHTML = "";
            // @ts-ignore
            window.google.accounts.id.renderButton(googleBtnRef.current, {
              type: "standard",
              theme: "outline",
              size: "large",
              text: "signin_with",
              shape: "pill",
              logo_alignment: "left",
              width: 280,
            });
            setIsGisLoaded(true);
          }
        }
      } catch (e) {
        console.warn("GSI notice:", e);
      }
    };

    initGis();
    const timer = setInterval(() => {
      // @ts-ignore
      if (window.google?.accounts?.id && !gisInitializedRef.current) {
        initGis();
        clearInterval(timer);
      }
    }, 300);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <motion.div 
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md" 
      variants={backdrop}
      style={{ pointerEvents: isPresent ? "auto" : "none" }}
      inert={!isPresent}
      initial="initial"
      animate="animate"
      exit="exit"
      onClick={() => { triggerHaptic("light"); onClose(); }}
    >
      <motion.div 
        className="bg-white w-full max-w-sm rounded-2xl max-h-[calc(100dvh-2rem)] overflow-y-auto shadow-lg flex flex-col border border-slate-200"
        role="dialog"
        aria-labelledby="syamsa-login-title"
        variants={content}
        onClick={e=>e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 flex items-center justify-between border-b border-slate-100 bg-slate-50/50">
          <div className="flex items-center gap-2">
            <img src={syamsaLogomark} alt="" width={32} height={32} className="w-8 h-8 rounded-lg object-contain shrink-0" decoding="async" />
            <div>
              <p className="font-bold text-sm text-slate-800 tracking-tight">Syamsa</p>
              <p className="text-xs text-slate-600">Madrasah Mu’allimin Muhammadiyah Yogyakarta</p>
            </div>
          </div>
          <button 
            type="button"
            aria-label="Tutup dialog masuk"
            onClick={() => { triggerHaptic("light"); onClose(); }} 
            className="w-10 h-10 shrink-0 rounded-full bg-white border border-slate-200 flex items-center justify-center hover:bg-slate-100 transition-colors shadow-2xs active:scale-90"
          >
            <X className="w-4 h-4 text-slate-500"/>
          </button>
        </div>

        {/* Body */}
        <div className="p-6 flex flex-col items-center justify-center text-center">
          <h2 id="syamsa-login-title" className="text-xl font-bold text-slate-900">Masuk ke Syamsa</h2>
          <p className="text-sm text-slate-600 mt-2 mb-5 max-w-[280px] leading-relaxed">
            Untuk akses presensi dan pendampingan asrama, gunakan akun Google yang terdaftar.
          </p>

          {/* Centered Google Button */}
          <div className="w-full flex items-center justify-center min-h-[48px] overflow-visible">
            <div 
              ref={googleBtnRef} 
              className="flex items-center justify-center [&>div]:!mx-auto [&>iframe]:!mx-auto" 
              style={{ display: "flex", justifyContent: "center", alignItems: "center", width: "100%" }}
            />
          </div>

          {/* Fallback button if GIS script still loading */}
          {!isGisLoaded && (
            <div className="w-full flex items-center justify-center">
              <button
                type="button"
                onClick={() => {
                  try {
                    // @ts-ignore
                    if (window.google?.accounts?.id) {
                      // @ts-ignore
                      window.google.accounts.id.prompt();
                    } else {
                      setErrorMsg("Sedang memuat Google SDK...");
                    }
                  } catch {
                    setErrorMsg("Gagal memanggil Google Login. Silakan coba lagi.");
                  }
                }}
                className="flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white rounded-full px-6 py-2.5 shadow-sm transition-all text-xs font-semibold mt-1 active:scale-95"
              >
                <span>Masuk dengan Google</span>
              </button>
            </div>
          )}

          {/* Error Alert with recovery hint */}
          {errorMsg && (
            <div className="w-full mt-4 bg-rose-50 border border-rose-200 rounded-2xl p-3 flex flex-col gap-1.5 text-left animate-in fade-in zoom-in-95 duration-200">
              <div className="flex items-start gap-2 text-rose-700">
                <ShieldAlert className="w-4 h-4 text-rose-500 flex-shrink-0 mt-0.5"/>
                <p className="text-xs text-rose-600 leading-relaxed font-medium">{errorMsg}</p>
              </div>
              <p className="text-[11px] text-amber-700 bg-amber-50/80 p-2 rounded-xl border border-amber-200/60 leading-relaxed">
                💡 <b>Petunjuk:</b> Jika email Anda sudah resmi namun belum terdeteksi, silakan klik tombol <b>"Pulihkan Data"</b> di pojok kanan bawah, lalu coba login kembali.
              </p>
            </div>
          )}

          {/* Success Alert */}
          {successMsg && (
            <div className="w-full mt-4 bg-emerald-50 border border-emerald-200 rounded-2xl p-3 flex items-start gap-2.5 text-emerald-700 text-left animate-in fade-in zoom-in-95 duration-200">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5"/>
              <p className="text-xs text-emerald-600 leading-relaxed font-medium">{successMsg}</p>
            </div>
          )}
          <p className="mt-5 text-xs text-slate-600 leading-relaxed">
            <a href="/privacy.html" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Informasi privasi (draf)<span className="sr-only"> (tab baru)</span></a>
            {" · "}
            <a href="/usage.html" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">Panduan penggunaan (draf)<span className="sr-only"> (tab baru)</span></a>
          </p>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1 text-[11px] text-slate-600">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600"/> Akses akun terdaftar
          </span>
          {onInjectMaster && (
            <button
              type="button"
              onClick={handleInject}
              disabled={isInjecting}
              className="flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-xl transition-all active:scale-95 disabled:opacity-60"
              style={{ background: injectDone ? "#d1fae5" : "#f1f5f9", color: injectDone ? "#065f46" : "#475569" }}
            >
              {isInjecting ? (
                <><RefreshCw className="w-3 h-3 animate-spin"/> Memulihkan...</>
              ) : injectDone ? (
                <><CheckCircle2 className="w-3 h-3 text-emerald-600"/> Berhasil!</>
              ) : (
                <><RefreshCw className="w-3 h-3"/> Pulihkan Data</>
              )}
            </button>
          )}
        </div>

      </motion.div>
    </motion.div>
  );
};
