import React, { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck, MapPin, Lock, KeyRound, Mail, Ban, RefreshCw, User, UserPlus, ArrowLeft } from 'lucide-react';
import type { UserLocation, UserRole } from '../types/school';
import { ModalDialog } from './ui/ModalDialog';
import { SimpulSekolahIcon } from './ui/SimpulSekolahIcon';

export interface AuthenticatedSession {
  token: string;
  user: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
    schoolId?: string;
    location: UserLocation;
  };
}

interface BootstrapStatus {
  schoolId?: string;
  requiresFirstRunClaim: boolean;
  smtpConfigured: boolean;
  googleClientIdConfigured: boolean;
  accountsHint: Array<{ email: string; role: UserRole; name: string }>;
}

interface GoogleAccountsApi {
  oauth2: {
    initTokenClient: (config: {
      client_id: string;
      scope: string;
      callback: (resp: { access_token?: string; error?: string }) => void;
    }) => { requestAccessToken: () => void };
  };
}

declare global {
  interface Window {
    google?: { accounts?: GoogleAccountsApi };
  }
}

interface AuthSecurityGateProps {
  onAuthenticated: (session: AuthenticatedSession) => void;
}

const LOCATION_CONSENT_KEY = 'simpul_sekolah_location_consent_v1';
const SCHOOL_WORKSPACE_KEY = 'simpul_sekolah_workspace_id_v1';

function readSavedSchoolId(): string {
  try {
    return window.localStorage.getItem(SCHOOL_WORKSPACE_KEY) || '';
  } catch {
    return '';
  }
}

function writeSavedSchoolId(val: string): void {
  try {
    const clean = val.trim().toLowerCase();
    if (clean) {
      window.localStorage.setItem(SCHOOL_WORKSPACE_KEY, clean);
    } else {
      window.localStorage.removeItem(SCHOOL_WORKSPACE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

interface SavedLocationConsent {
  granted: true;
  grantedAt: string;
  lastLocation?: UserLocation;
}

function readSavedLocationConsent(): SavedLocationConsent | null {
  try {
    const raw = window.localStorage.getItem(LOCATION_CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedLocationConsent>;
    if (parsed && parsed.granted === true) {
      return {
        granted: true,
        grantedAt: typeof parsed.grantedAt === 'string' ? parsed.grantedAt : new Date().toISOString(),
        lastLocation:
          parsed.lastLocation &&
          typeof parsed.lastLocation.latitude === 'number' &&
          typeof parsed.lastLocation.longitude === 'number'
            ? parsed.lastLocation
            : undefined,
      };
    }
  } catch {
    // Ignore storage read errors (e.g. private mode restrictions)
  }
  return null;
}

function writeSavedLocationConsent(loc: UserLocation): void {
  try {
    const payload: SavedLocationConsent = {
      granted: true,
      grantedAt: new Date().toISOString(),
      lastLocation: loc,
    };
    window.localStorage.setItem(LOCATION_CONSENT_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage write errors
  }
}

function clearSavedLocationConsent(): void {
  try {
    window.localStorage.removeItem(LOCATION_CONSENT_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

export const AuthSecurityGate: React.FC<AuthSecurityGateProps> = ({ onAuthenticated }) => {
  const [bootstrap, setBootstrap] = useState<BootstrapStatus | null>(null);
  const [schoolId, setSchoolId] = useState<string>(() =>
    typeof window !== 'undefined' ? readSavedSchoolId() : ''
  );
  const [identifier, setIdentifier] = useState('');
  const [passcode, setPasscode] = useState('');
  const [location, setLocation] = useState<UserLocation | null>(
    () => readSavedLocationConsent()?.lastLocation ?? null
  );
  const [locStatus, setLocStatus] = useState<'idle' | 'requesting' | 'granted' | 'denied'>(() =>
    readSavedLocationConsent()?.lastLocation ? 'granted' : 'idle'
  );
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [regIdentifier, setRegIdentifier] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [registerNotice, setRegisterNotice] = useState<string | null>(null);
  const [unregisteredAccount, setUnregisteredAccount] = useState<{
    identifier: string;
    message: string;
  } | null>(null);

  // 2FA state
  const [challenge, setChallenge] = useState<{
    schoolId?: string;
    challengeId: string;
    email: string;
    sentViaSmtp: boolean;
    smtpStatus?: 'sent' | 'unconfigured' | 'send_failed';
    encryptedEnvelope: string;
    previewOtp?: string;
    isNewRegistration?: boolean;
  } | null>(null);
  const [otpInput, setOtpInput] = useState('');

  useEffect(() => {
    const clean = schoolId.trim();
    writeSavedSchoolId(clean);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const qs = clean ? `?schoolId=${encodeURIComponent(clean)}` : '';
      fetch(`/api/auth/bootstrap-status${qs}`, { signal: controller.signal })
        .then(async (r) => {
          const data = await r.json();
          if (!r.ok) {
            setErrorMsg(data.error || 'Kode Sekolah / NPSN tidak valid.');
            return;
          }
          setErrorMsg((prev) =>
            prev && /kode sekolah/i.test(prev) ? null : prev
          );
          setBootstrap(data as BootstrapStatus);
        })
        .catch((err) => {
          if (err?.name !== 'AbortError') {
            setErrorMsg('Gagal menghubungi server keamanan.');
          }
        });
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [schoolId]);

  // Restore saved location consent so returning users do not see the consent screen repeatedly
  useEffect(() => {
    const saved = readSavedLocationConsent();
    if (!saved) return;

    let cancelled = false;
    let permStatusRef: PermissionStatus | null = null;

    const refreshLocationSilently = () => {
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return;
          const freshLoc: UserLocation = {
            latitude: Number(pos.coords.latitude.toFixed(6)),
            longitude: Number(pos.coords.longitude.toFixed(6)),
            accuracy: Math.round(pos.coords.accuracy || 25),
            cityHint: 'Terdeteksi via GPS / Peramban',
            capturedAt: new Date().toISOString(),
          };
          setLocation(freshLoc);
          setLocStatus('granted');
          writeSavedLocationConsent(freshLoc);
        },
        (err) => {
          if (cancelled) return;
          if (err.code === err.PERMISSION_DENIED) {
            clearSavedLocationConsent();
            setLocation(null);
            setLocStatus('denied');
            setBlockedReason(
              'Izin berbagi lokasi telah dicabut di peramban. Setujui kembali akses lokasi untuk masuk.'
            );
          } else if (saved.lastLocation) {
            // Keep previously consented location if GPS lookup merely timed out
            setLocation(saved.lastLocation);
            setLocStatus('granted');
          } else {
            setLocStatus('idle');
          }
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }
      );
    };

    const initCheck = async () => {
      if (navigator.permissions?.query) {
        try {
          const status = await navigator.permissions.query({ name: 'geolocation' });
          if (cancelled) return;
          permStatusRef = status;

          status.onchange = () => {
            if (cancelled) return;
            if (status.state !== 'granted') {
              clearSavedLocationConsent();
              setLocation(null);
              setLocStatus(status.state === 'denied' ? 'denied' : 'idle');
              if (status.state === 'denied') {
                setBlockedReason(
                  'Izin berbagi lokasi telah dicabut di peramban. Setujui kembali akses lokasi untuk masuk.'
                );
              }
            }
          };

          if (status.state === 'denied') {
            clearSavedLocationConsent();
            setLocation(null);
            setLocStatus('denied');
            setBlockedReason(
              'Izin berbagi lokasi telah dicabut di peramban. Setujui kembali akses lokasi untuk masuk.'
            );
            return;
          }

          if (status.state === 'prompt') {
            // Browser no longer holds persistent permission — clear stale consent flag
            clearSavedLocationConsent();
            setLocation(null);
            setLocStatus('idle');
            return;
          }

          // Permission is still granted in the browser
          if (saved.lastLocation) {
            setLocation(saved.lastLocation);
            setLocStatus('granted');
          }
          refreshLocationSilently();
          return;
        } catch {
          // Permissions API unavailable for geolocation — fall back to saved consent + silent refresh
        }
      }

      if (saved.lastLocation) {
        setLocation(saved.lastLocation);
        setLocStatus('granted');
      }
      refreshLocationSilently();
    };

    void initCheck();

    return () => {
      cancelled = true;
      if (permStatusRef) {
        permStatusRef.onchange = null;
      }
    };
  }, []);

  const reportBlocked = async (reason: string) => {
    setBlockedReason(reason);
    try {
      await fetch('/api/security/blocked-attempt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolId: schoolId.trim() || undefined,
          email: identifier,
          reason,
        }),
      });
    } catch {
      // Best-effort log
    }
  };

  const handleApproveLocation = () => {
    setErrorMsg(null);
    setLocStatus('requesting');
    if (!navigator.geolocation) {
      clearSavedLocationConsent();
      setLocStatus('denied');
      reportBlocked('Perangkat atau peramban tidak mendukung pelacakan lokasi GPS.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const captured: UserLocation = {
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 25),
          cityHint: 'Terdeteksi via GPS / Peramban',
          capturedAt: new Date().toISOString(),
        };
        writeSavedLocationConsent(captured);
        setLocation(captured);
        setLocStatus('granted');
      },
      (err) => {
        clearSavedLocationConsent();
        setLocStatus('denied');
        const lowerMsg = (err.message || '').toLowerCase();
        let msg = 'Gagal memperoleh lokasi perangkat.';
        if (lowerMsg.includes('permissions policy') || lowerMsg.includes('feature policy')) {
          msg =
            'Izin lokasi diblokir oleh kebijakan pratinjau. Muat ulang halaman atau buka di tab baru dan izinkan Akses Lokasi.';
        } else if (err.code === err.PERMISSION_DENIED) {
          msg =
            'Izin berbagi lokasi ditolak. Sesuai kebijakan keamanan sekolah, akses login tidak ditampilkan tanpa persetujuan lokasi.';
        } else if (err.code === err.TIMEOUT) {
          msg = 'Waktu pembacaan lokasi habis. Pastikan GPS/Lokasi perangkat aktif lalu coba kembali.';
        }
        reportBlocked(msg);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }
    );
  };

  const handleRefuseLocation = () => {
    clearSavedLocationConsent();
    setLocStatus('denied');
    setLocation(null);
    reportBlocked('Pengguna menolak persetujuan berbagi lokasi, login, dan pencatatan aktivitas.');
  };

  const openRegisterView = (prefillId?: string) => {
    const chosenId = (prefillId ?? unregisteredAccount?.identifier ?? '').trim();
    setAuthMode('register');
    setRegIdentifier(chosenId);
    setRegPassword('');
    setRegConfirmPassword('');
    setErrorMsg(null);
    setUnregisteredAccount(null);
    setRegisterNotice(
      chosenId
        ? `Silakan lengkapi kata sandi untuk mendaftarkan akun "${chosenId}" secara mandiri.`
        : null
    );
  };

  const handleSubmitCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setUnregisteredAccount(null);

    if (locStatus !== 'granted' || !location) {
      await reportBlocked('Percobaan masuk tanpa persetujuan lokasi.');
      return;
    }

    if (!identifier.trim() || !passcode.trim()) {
      setErrorMsg('ID / Email dan kata sandi wajib diisi.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = bootstrap?.requiresFirstRunClaim
        ? '/api/auth/claim-admin'
        : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolId: schoolId.trim() || undefined,
          email: identifier.trim(),
          identifier: identifier.trim(),
          passcode,
          consentGranted: true,
          location,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 404 || data.accountNotRegistered) {
          const missingId = (data.suggestedIdentifier || identifier.trim()).trim();
          setErrorMsg(null);
          setUnregisteredAccount({
            identifier: missingId,
            message: `Akun "${missingId}" tidak ditemukan di database sekolah. Anda belum memiliki akun dengan ID/Email tersebut — ayo buat akun baru sekarang agar bisa masuk ke Simpul Sekolah.`,
          });
          return;
        }
        if (res.status === 403) {
          setBlockedReason(data.error || 'Akses diblokir oleh sistem keamanan.');
        } else {
          setErrorMsg(data.error || 'ID atau kata sandi tidak sesuai.');
        }
        return;
      }

      setChallenge(data);
    } catch {
      setErrorMsg('Terjadi gangguan jaringan saat autentikasi.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (locStatus !== 'granted' || !location) {
      await reportBlocked('Percobaan pendaftaran tanpa persetujuan lokasi.');
      return;
    }

    const cleanId = regIdentifier.trim();
    if (cleanId.length < 3) {
      setErrorMsg('ID Pengguna / Email minimal 3 karakter.');
      return;
    }

    if (regPassword.length < 6) {
      setErrorMsg('Kata sandi minimal 6 karakter.');
      return;
    }

    if (regPassword !== regConfirmPassword) {
      setErrorMsg('Kata sandi dan pengulangan kata sandi tidak sama.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolId: schoolId.trim() || undefined,
          identifier: cleanId,
          email: cleanId,
          password: regPassword,
          confirmPassword: regConfirmPassword,
          consentGranted: true,
          location,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 403) {
          setBlockedReason(data.error || 'Akses diblokir oleh sistem keamanan.');
        } else {
          setErrorMsg(data.error || 'Gagal mendaftarkan akun baru.');
        }
        return;
      }
      setOtpInput('');
      setChallenge({ ...data, isNewRegistration: true });
    } catch {
      setErrorMsg('Terjadi gangguan jaringan saat mendaftarkan akun baru.');
    } finally {
      setLoading(false);
    }
  };

  const submitGoogleAccessToken = async (googleAccessToken: string) => {
    if (!location) return;
    setLoading(true);
    setErrorMsg(null);
    setUnregisteredAccount(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolId: schoolId.trim() || undefined,
          googleAccessToken,
          consentGranted: true,
          location,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 404 || data.accountNotRegistered) {
          const missingId = (data.suggestedIdentifier || '').trim();
          setErrorMsg(null);
          setUnregisteredAccount({
            identifier: missingId,
            message: missingId
              ? `Akun Google "${missingId}" belum terdaftar di database sekolah. Ayo buat akun baru sekarang agar email tersebut dapat digunakan.`
              : 'Akun Google Anda belum terdaftar di database sekolah. Ayo buat akun baru sekarang.',
          });
          return;
        }
        setErrorMsg(data.error || 'Login Google gagal.');
        return;
      }
      setChallenge(data);
    } catch {
      setErrorMsg('Gagal menghubungi server saat memverifikasi akun Google.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
    if (!clientId) {
      setErrorMsg(
        'Tombol Masuk dengan Google memerlukan VITE_GOOGLE_CLIENT_ID pada pengaturan server/Vercel. Silakan masuk menggunakan ID/Email dan kata sandi di atas.'
      );
      return;
    }

    const triggerClient = () => {
      const api = window.google?.accounts;
      if (!api?.oauth2) {
        setErrorMsg('Gagal memuat layanan Google Identity. Gunakan ID/Email dan kata sandi.');
        return;
      }
      const client = api.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'openid email profile',
        callback: (resp) => {
          if (resp.access_token) {
            submitGoogleAccessToken(resp.access_token);
          } else {
            setErrorMsg('Login Google dibatalkan.');
          }
        },
      });
      client.requestAccessToken();
    };

    if (window.google?.accounts?.oauth2) {
      triggerClient();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = triggerClient;
    script.onerror = () =>
      setErrorMsg('Tidak dapat memuat script Google Login. Gunakan ID/Email dan kata sandi.');
    document.head.appendChild(script);
  };

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    setErrorMsg(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/2fa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolId: challenge.schoolId || schoolId.trim() || undefined,
          challengeId: challenge.challengeId,
          otp: otpInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Kode verifikasi 2FA tidak valid.');
        return;
      }
      onAuthenticated({ token: data.token, user: data.user });
    } catch {
      setErrorMsg('Gagal memverifikasi kode 2FA.');
    } finally {
      setLoading(false);
    }
  };

  if (blockedReason) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-white border border-red-200 rounded-xl p-8">
          <div className="flex items-center gap-3 text-red-700 mb-4">
            <Ban className="w-7 h-7 shrink-0" />
            <h1 className="text-xl font-bold text-slate-900">Akses Diblokir Kebijakan Keamanan</h1>
          </div>
          <p className="text-sm text-slate-700 leading-relaxed mb-4">
            Sistem tidak dapat menampilkan halaman login apabila pengguna tidak menyetujui berbagi lokasi, pencatatan login, dan riwayat aktivitas. Kejadian ini telah dicatat ke dasbor Admin.
          </p>
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs font-mono text-red-800 mb-6">
            Status: BLOCKED · Alasan: {blockedReason}
          </div>
          <button
            type="button"
            onClick={() => {
              setBlockedReason(null);
              setLocStatus('idle');
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Tinjau Ulang Persetujuan Lokasi
          </button>
        </div>
      </div>
    );
  }

  const locationApproved = locStatus === 'granted' && location !== null;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center p-3 sm:p-6">
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-12">
        {/* Left Institutional Column (Compact header bar on smartphone, full panel on tablet/desktop) */}
        <div className="md:col-span-5 bg-slate-900 text-white px-5 py-4 sm:p-7 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 md:mb-6">
              <SimpulSekolahIcon
                className="w-10 h-10 md:w-14 md:h-14 shrink-0"
                title="Lambang Simpul Sekolah"
              />
              <div className="min-w-0">
                <h1 className="text-base md:text-lg font-bold tracking-tight text-white">
                  Simpul Sekolah
                </h1>
                <p className="text-[11px] md:text-xs leading-snug text-slate-300">
                  Sistem Informasi Manajemen Pendidikan Utuh dan Lengkap Sekolah
                </p>
              </div>
            </div>

            <div className="hidden md:block">
              <h2 className="text-xl font-semibold text-white mb-3 text-balance">
                Satu Simpul Terpadu untuk Seluruh Tata Kelola Sekolah
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed mb-6">
                Kelola data pokok siswa dan pegawai ASN/PPPK, surat resmi berkop nasional maupun Aksara Bali dengan tanda tangan digital tersertifikasi, arsip barcode surat masuk/keluar, inventaris sarpras, serta laporan keuangan sekolah dalam satu sistem yang aman dan terenkripsi.
              </p>
            </div>
          </div>

          <div className="hidden md:block space-y-3 border-t border-slate-800 pt-5 text-xs text-slate-300">
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <span>Keamanan berlapis dengan enkripsi brankas AES-256-GCM hingga ke basis data.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <KeyRound className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <span>Verifikasi dua faktor (2FA) via email yang tersimpan aman di Prisma Postgres (RLS).</span>
            </div>
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <span>Persetujuan lokasi & pencatatan aktivitas real-time untuk pengawasan Admin.</span>
            </div>
          </div>
        </div>

        {/* Right Sequential Step Column */}
        <div className="md:col-span-7 p-5 sm:p-7 md:p-9 flex flex-col justify-center">
          {/* STEP 1: Mandatory Location Consent Only (Hidden automatically once approved) */}
          {!locationApproved && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Persetujuan Lokasi & Audit Keamanan
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Sebelum masuk, aplikasi mewajibkan izin lokasi GPS serta pencatatan aktivitas untuk pemantauan keamanan Admin.
                </p>
              </div>

              <div className="border border-slate-200 rounded-lg p-5 bg-slate-50 space-y-4">
                <div className="flex items-start gap-3">
                  <MapPin className="w-5 h-5 text-blue-900 shrink-0 mt-0.5" />
                  <div className="text-sm text-slate-700 leading-relaxed">
                    Dengan memilih <strong>Setujui & Bagikan Lokasi</strong>, Anda menyetujui koordinat lokasi, riwayat login, dan seluruh aksi di aplikasi dicatat untuk keamanan sekolah. Jika tidak menyetujui, halaman login tidak akan ditampilkan.
                  </div>
                </div>

                <div className="flex flex-col lg:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleApproveLocation}
                    disabled={locStatus === 'requesting'}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold bg-blue-900 text-white rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <MapPin className="w-4 h-4 shrink-0" />
                    {locStatus === 'requesting'
                      ? 'Meminta Izin Lokasi...'
                      : 'Setujui & Bagikan Lokasi'}
                  </button>

                  <button
                    type="button"
                    onClick={handleRefuseLocation}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium border border-red-200 text-red-700 bg-white rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                  >
                    <ShieldAlert className="w-4 h-4" />
                    Tolak
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2A: Clean Login View (ID, Password, and Masuk dengan Google) */}
          {locationApproved && !challenge && authMode === 'login' && (
            <form onSubmit={handleSubmitCredentials} className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  {bootstrap?.requiresFirstRunClaim
                    ? 'Aktivasi Akun Admin Pertama'
                    : 'Masuk ke Simpul Sekolah'}
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  {bootstrap?.requiresFirstRunClaim
                    ? 'Masukkan ID/Email Admin dan buat kata sandi keamanan untuk melanjutkan.'
                    : 'Masukkan ID atau Email terdaftar dan kata sandi Anda, atau masuk dengan Google.'}
                </p>
              </div>

              <div>
                <label htmlFor="login-school-id" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Kode Sekolah / NPSN <span className="text-xs font-normal text-slate-400">(pembeda data)</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-school-id"
                    type="text"
                    value={schoolId}
                    onChange={(e) => {
                      setSchoolId(e.target.value);
                      if (unregisteredAccount) setUnregisteredAccount(null);
                    }}
                    placeholder="Contoh: 50103241 atau sdn2-padangsambian"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Gunakan NPSN atau kode unik sekolah agar data terpisah aman dari sekolah lain. Kosongkan untuk ruang bawaan.
                </p>
              </div>

              <div>
                <label htmlFor="login-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                  ID Pengguna / Email
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="login-email"
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => {
                      setIdentifier(e.target.value);
                      if (unregisteredAccount) setUnregisteredAccount(null);
                    }}
                    placeholder="Contoh: admin atau nama@gmail.com"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-passcode" className="block text-sm font-medium text-slate-700 mb-1.5">
                  {bootstrap?.requiresFirstRunClaim
                    ? 'Kata Sandi Admin (min. 6 karakter)'
                    : 'Kata Sandi'}
                </label>
                <input
                  id="login-passcode"
                  type="password"
                  required
                  minLength={6}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Masukkan kata sandi"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
                />
              </div>

              <ModalDialog
                open={Boolean(unregisteredAccount)}
                onClose={() => setUnregisteredAccount(null)}
                title="Akun Belum Terdaftar"
                subtitle="Periksa kembali alamat email/ID atau buat akun baru."
                icon={<UserPlus className="w-4 h-4 text-amber-700" />}
                size="sm"
                footer={
                  <>
                    <button
                      type="button"
                      onClick={() => setUnregisteredAccount(null)}
                      className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer transition-colors"
                    >
                      Tutup
                    </button>
                    {unregisteredAccount && (
                      <button
                        type="button"
                        onClick={() => openRegisterView(unregisteredAccount.identifier)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Buat Akun Baru Sekarang
                      </button>
                    )}
                  </>
                }
              >
                <p className="text-sm text-slate-700 leading-relaxed">
                  {unregisteredAccount?.message}
                </p>
              </ModalDialog>

              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-900 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                {loading
                  ? 'Memeriksa Kredensial...'
                  : bootstrap?.requiresFirstRunClaim
                  ? 'Aktifkan Admin & Kirim Kode 2FA'
                  : 'Masuk'}
              </button>

              {!bootstrap?.requiresFirstRunClaim && (
                <>
                  <p className="text-center text-sm text-slate-600">
                    Belum punya akun?{' '}
                    <button
                      type="button"
                      onClick={() => openRegisterView(unregisteredAccount?.identifier || '')}
                      className="font-semibold text-blue-900 hover:text-blue-700 underline underline-offset-2 cursor-pointer"
                    >
                      Ayo daftar sekarang.
                    </button>
                  </p>

                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-slate-200" />
                    <span className="shrink mx-3 text-xs text-slate-400">atau</span>
                    <div className="flex-grow border-t border-slate-200" />
                  </div>

                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={loading}
                    className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 bg-white border border-slate-300 text-slate-800 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    Masuk dengan Google
                  </button>
                </>
              )}
            </form>
          )}

          {/* STEP 2B: Self-Registration View (Automatically redirected when ID/Email is unregistered) */}
          {locationApproved && !challenge && authMode === 'register' && (
            <form onSubmit={handleSubmitRegister} className="space-y-4">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Daftar Akun Baru</h2>
                <p className="text-sm text-slate-600 mt-1">
                  Lengkapi ID Pengguna / Email dan kata sandi untuk mendaftarkan akun Anda secara mandiri.
                </p>
              </div>

              {registerNotice && (
                <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-900">
                  {registerNotice}
                </div>
              )}

              <div>
                <label htmlFor="reg-school-id" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Kode Sekolah / NPSN <span className="text-xs font-normal text-slate-400">(pembeda data)</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reg-school-id"
                    type="text"
                    value={schoolId}
                    onChange={(e) => setSchoolId(e.target.value)}
                    placeholder="Contoh: 50103241 atau sdn2-padangsambian"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
                  />
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Pastikan kode sekolah sama dengan kode yang diberikan Admin/Kepala Sekolah Anda.
                </p>
              </div>

              <div>
                <label htmlFor="reg-identifier" className="block text-sm font-medium text-slate-700 mb-1.5">
                  ID Pengguna / Email
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="reg-identifier"
                    type="text"
                    required
                    minLength={3}
                    value={regIdentifier}
                    onChange={(e) => setRegIdentifier(e.target.value)}
                    placeholder="Contoh: guru.baru@gmail.com"
                    className="w-full pl-9 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reg-password" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Kata Sandi (min. 6 karakter)
                </label>
                <input
                  id="reg-password"
                  type="password"
                  required
                  minLength={6}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  placeholder="Masukkan kata sandi baru"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
                />
              </div>

              <div>
                <label htmlFor="reg-confirm-password" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Ulangi Kata Sandi
                </label>
                <input
                  id="reg-confirm-password"
                  type="password"
                  required
                  minLength={6}
                  value={regConfirmPassword}
                  onChange={(e) => setRegConfirmPassword(e.target.value)}
                  placeholder="Ketik ulang kata sandi"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
                />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-900 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                {loading ? 'Memproses Pendaftaran...' : 'Daftar'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setErrorMsg(null);
                  setRegisterNotice(null);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Sudah punya akun? Kembali ke Masuk
              </button>
            </form>
          )}

          {/* STEP 3: 2FA Email Verification View (login or new registration) */}
          {locationApproved && challenge && (
            <form onSubmit={handleVerify2FA} className="space-y-5">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-lg bg-blue-50 text-blue-900 shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-900">
                    {challenge.isNewRegistration
                      ? 'Masukkan Kode 2FA untuk Daftar Baru'
                      : 'Periksa Email Anda untuk Kode 2FA'}
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    {challenge.isNewRegistration ? (
                      <>
                        Kode verifikasi pendaftaran akun baru untuk{' '}
                        <span className="font-medium text-slate-900">{challenge.email}</span> telah diterbitkan. Silakan cek email Anda lalu masukkan kode 2FA 6-digit di bawah ini untuk mengaktifkan akun.
                      </>
                    ) : (
                      <>
                        Kami telah mengirimkan kode verifikasi keamanan 6-digit ke{' '}
                        <span className="font-medium text-slate-900">{challenge.email}</span>. Silakan cek kotak masuk/spam email Anda lalu masukkan kode di bawah ini untuk melanjutkan.
                      </>
                    )}
                  </p>
                </div>
              </div>

              {challenge.previewOtp && !challenge.sentViaSmtp && (
                <div className="border border-amber-200 rounded-lg p-3.5 bg-amber-50/70 text-xs text-amber-900 space-y-1">
                  <div>
                    {challenge.smtpStatus === 'send_failed'
                      ? 'Pengiriman email SMTP gagal (periksa Sandi Aplikasi Gmail 16 huruf, port SMTP, dan log server). Kode sementara:'
                      : 'Layanan email SMTP belum aktif di server (pastikan variabel SMTP sudah diisi di Vercel lalu redeploy). Kode sementara:'}
                  </div>
                  <div className="text-sm font-mono font-bold text-blue-900">
                    <span data-testid="preview-otp">{challenge.previewOtp}</span>
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="otp-input" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Kode Verifikasi 2FA (6 Digit)
                </label>
                <input
                  id="otp-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  placeholder="000000"
                  className="w-full px-3.5 py-2.5 text-lg font-mono tracking-widest border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
                />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setChallenge(null);
                    setOtpInput('');
                    setErrorMsg(null);
                  }}
                  className="px-4 py-2.5 border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Kembali
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 px-4 py-2.5 bg-blue-900 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {loading
                    ? 'Memverifikasi...'
                    : challenge.isNewRegistration
                    ? 'Verifikasi Kode 2FA & Aktifkan Akun'
                    : 'Verifikasi Kode 2FA & Lanjut'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
