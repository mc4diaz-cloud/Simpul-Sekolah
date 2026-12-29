import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Building2,
  Users,
  UserCheck,
  FileText,
  Package,
  Wallet,
  Shield,
  Search,
  Bell,
  LogOut,
  Menu,
  X,
  Lock,
} from 'lucide-react';
import type {
  SchoolDatabaseSnapshot,
  SchoolProfile,
  Student,
  StaffMember,
  OfficialLetter,
  InventoryItem,
  FinanceEntry,
  AuditLogEntry,
  UserRole,
  ChangeRequest,
} from './types/school';
import { AuthSecurityGate, type AuthenticatedSession } from './components/AuthSecurityGate';
import { DashboardHome } from './components/DashboardHome';
import { SchoolDataModule } from './components/SchoolDataModule';
import { StudentDataModule } from './components/StudentDataModule';
import { StaffDataModule } from './components/StaffDataModule';
import { LettersModule } from './components/LettersModule';
import { InventoryModule } from './components/InventoryModule';
import { FinanceModule } from './components/FinanceModule';
import { AdminMonitorModule } from './components/AdminMonitorModule';
import { QuickSearchPalette } from './components/QuickSearchPalette';
import {
  NotificationCenterModal,
  NotificationPopupModal,
  inferNotificationMeta,
  type AppNotification,
} from './components/ui/NotificationModal';
import { SimpulSekolahIcon } from './components/ui/SimpulSekolahIcon';
import { encryptPayloadAES256 } from './utils/cryptoEngine';
import {
  readGitHubAutoDownloadRecord,
  runAutoDownloadOnFirstAccess,
  type GitHubAutoDownloadRecord,
  type GitHubReleaseAssetInfo,
} from './utils/githubAssetSync';

export default function App() {
  const [session, setSession] = useState<AuthenticatedSession | null>(null);
  const [data, setData] = useState<SchoolDatabaseSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [studentSubTab, setStudentSubTab] = useState<'list' | 'summary'>('list');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sseConnected, setSseConnected] = useState(false);
  const [activeNotification, setActiveNotification] = useState<AppNotification | null>(null);
  const [notifCenterOpen, setNotifCenterOpen] = useState(false);
  const [githubSyncStatus, setGithubSyncStatus] = useState<{
    info: GitHubReleaseAssetInfo | null;
    record: GitHubAutoDownloadRecord | null;
  }>(() => ({
    info: null,
    record: typeof window !== 'undefined' ? readGitHubAutoDownloadRecord() : null,
  }));

  const showToast = useCallback(
    (
      msg: string,
      opts?: Partial<Pick<AppNotification, 'title' | 'variant' | 'detail' | 'actionLabel' | 'onAction'>>
    ) => {
      const inferred = inferNotificationMeta(msg);
      setActiveNotification({
        id: `notif-${Date.now()}`,
        title: opts?.title || inferred.title,
        variant: opts?.variant || inferred.variant,
        message: msg,
        detail: opts?.detail,
        actionLabel: opts?.actionLabel,
        onAction: opts?.onAction,
        timestamp: new Date().toISOString(),
      });
    },
    []
  );

  const apiFetch = useCallback(
    async (url: string, options?: RequestInit) => {
      if (!session) throw new Error('Belum masuk.');
      const res = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
          ...(options?.headers || {}),
        },
      });
      if (res.status === 401) {
        const err = await res.json().catch(() => ({}));
        setSession(null);
        setData(null);
        setActiveTab('dashboard');
        showToast(err.error || 'Sesi login telah berakhir. Silakan masuk kembali.');
        throw new Error(err.error || 'Sesi login telah berakhir.');
      }
      if (res.status === 403) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Akses ditolak.');
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Terjadi kesalahan server.');
      }
      return res.json();
    },
    [session, showToast]
  );

  const loadSnapshot = useCallback(async () => {
    if (!session) return;
    try {
      const snapshot = (await apiFetch('/api/data/snapshot')) as SchoolDatabaseSnapshot;
      setData(snapshot);
      // Maintain encrypted offline backup using an unpredictable per-tab sessionStorage secret
      let backupSecret = '';
      try {
        backupSecret = sessionStorage.getItem('simpul_sekolah_backup_key') || '';
        if (!backupSecret) {
          const bytes = new Uint8Array(24);
          crypto.getRandomValues(bytes);
          backupSecret = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
          sessionStorage.setItem('simpul_sekolah_backup_key', backupSecret);
        }
      } catch {
        backupSecret = '';
      }
      if (backupSecret) {
        encryptPayloadAES256(JSON.stringify(snapshot), backupSecret)
          .then((encrypted) => {
            localStorage.setItem(`simpul_sekolah_enc_backup_${session.user.id}`, encrypted);
          })
          .catch(() => {});
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat data.');
    }
  }, [session, apiFetch, showToast]);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  // Real-time Admin SSE activity stream
  useEffect(() => {
    if (!session || session.user.role !== 'admin') return;
    const es = new EventSource(
      `/api/admin/activity-stream?token=${encodeURIComponent(session.token)}`
    );
    es.onopen = () => setSseConnected(true);
    es.onmessage = (ev) => {
      try {
        const entry = JSON.parse(ev.data) as AuditLogEntry;
        setData((prev) =>
          prev
            ? {
                ...prev,
                auditLogs: [entry, ...prev.auditLogs.filter((x) => x.id !== entry.id)].slice(0, 400),
              }
            : prev
        );
      } catch {
        // Ignore malformed SSE event
      }
    };
    es.onerror = () => setSseConnected(false);
    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [session]);

  // Real-time collaborative data & approval queue sync for all signed-in users
  useEffect(() => {
    if (!session) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const es = new EventSource(
      `/api/collab/stream?token=${encodeURIComponent(session.token)}`
    );
    es.onmessage = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        loadSnapshot();
      }, 250);
    };
    return () => {
      if (timer) clearTimeout(timer);
      es.close();
    };
  }, [session, loadSnapshot]);

  // Keyboard shortcut Ctrl/Cmd + K for quick search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (session) setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [session]);

  // Automatically download GitHub Release assets on a user's first access to the web app
  useEffect(() => {
    let active = true;
    const configuredRepo = data?.school?.githubRepoUrl || import.meta.env.VITE_GITHUB_REPO || null;
    runAutoDownloadOnFirstAccess({ repoOverride: configuredRepo })
      .then((res) => {
        if (!active) return;
        setGithubSyncStatus({ info: res.info, record: res.record });
      })
      .catch(() => {
        // Silent background asset sync
      });
    return () => {
      active = false;
    };
  }, [data?.school?.githubRepoUrl, showToast]);

  const pendingLetters = useMemo(
    () => data?.letters.filter((l) => l.status === 'Menunggu Persetujuan') || [],
    [data]
  );
  const pendingChangeRequests = useMemo(
    () => (data?.changeRequests || []).filter((r) => r.status === 'Menunggu'),
    [data]
  );
  const pendingApprovalsCount =
    session?.user.role === 'admin'
      ? pendingLetters.length + pendingChangeRequests.length
      : pendingLetters.length;

  if (!session) {
    return (
      <>
        <AuthSecurityGate onAuthenticated={setSession} />
        <NotificationPopupModal
          notification={activeNotification}
          onClose={() => setActiveNotification(null)}
        />
      </>
    );
  }

  const navItems = [
    { id: 'dashboard', label: 'Dasbor Ringkas', icon: LayoutDashboard, visible: true },
    { id: 'sekolah', label: 'Data Sekolah', icon: Building2, visible: true },
    { id: 'siswa', label: 'Data Siswa', icon: Users, visible: true },
    { id: 'pegawai', label: 'Data Pegawai', icon: UserCheck, visible: true },
    { id: 'surat', label: 'Surat & Arsip', icon: FileText, visible: true },
    { id: 'inventaris', label: 'Inventaris', icon: Package, visible: true },
    { id: 'keuangan', label: 'Keuangan & Aturan BOS', icon: Wallet, visible: true },
    { id: 'monitor', label: 'Monitor Admin', icon: Shield, visible: session.user.role === 'admin' },
  ].filter((item) => item.visible);

  const handlePendingResponse = (res: { status?: string; message?: string; request?: ChangeRequest }) => {
    if (res?.status === 'pending_approval' && res.request) {
      const reqItem = res.request;
      setData((prev) =>
        prev
          ? {
              ...prev,
              changeRequests: [
                reqItem,
                ...(prev.changeRequests || []).filter((r) => r.id !== reqItem.id),
              ],
            }
          : prev
      );
      showToast(
        res.message || 'Usulan Anda dikirim ke antrean persetujuan Admin/Kepala Sekolah.',
        {
          title: 'Menunggu Persetujuan Admin',
          variant: 'info',
          detail: reqItem.summary,
        }
      );
      return true;
    }
    return false;
  };

  const handleSaveSchool = async (updated: SchoolProfile) => {
    const res = await apiFetch('/api/school', {
      method: 'PUT',
      body: JSON.stringify(updated),
    });
    if (handlePendingResponse(res)) return;
    setData((prev) => (prev ? { ...prev, school: res } : prev));
    showToast('Profil & kop surat sekolah diperbarui.');
  };

  const handleAddStudent = async (student: Omit<Student, 'id' | 'createdAt' | 'updatedAt'>) => {
    const created = await apiFetch('/api/students', {
      method: 'POST',
      body: JSON.stringify(student),
    });
    setData((prev) => (prev ? { ...prev, students: [created, ...prev.students] } : prev));
    showToast('Data siswa ditambahkan & disinkronkan.');
  };

  const handleDeleteStudent = async (id: string) => {
    const res = await apiFetch(`/api/students/${id}`, { method: 'DELETE' });
    if (handlePendingResponse(res)) return;
    setData((prev) =>
      prev ? { ...prev, students: prev.students.filter((s) => s.id !== id) } : prev
    );
    showToast('Data siswa dihapus.');
  };

  const handleImportStudents = async (rows: Array<Omit<Student, 'id' | 'createdAt' | 'updatedAt'>>) => {
    const res = (await apiFetch('/api/students/import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    })) as { createdCount: number; updatedCount: number; students: Student[] };
    setData((prev) => (prev ? { ...prev, students: res.students } : prev));
    showToast(`Impor Excel siswa: ${res.updatedCount} diperbarui, ${res.createdCount} ditambahkan.`);
  };

  const handleAddStaff = async (member: Omit<StaffMember, 'id' | 'createdAt' | 'updatedAt'>) => {
    const created = await apiFetch('/api/staff', {
      method: 'POST',
      body: JSON.stringify(member),
    });
    setData((prev) => (prev ? { ...prev, staff: [created, ...prev.staff] } : prev));
    showToast('Data pegawai ditambahkan.');
  };

  const handleDeleteStaff = async (id: string) => {
    const res = await apiFetch(`/api/staff/${id}`, { method: 'DELETE' });
    if (handlePendingResponse(res)) return;
    setData((prev) =>
      prev ? { ...prev, staff: prev.staff.filter((s) => s.id !== id) } : prev
    );
    showToast('Data pegawai dihapus.');
  };

  const handleImportStaff = async (rows: Array<Omit<StaffMember, 'id' | 'createdAt' | 'updatedAt'>>) => {
    const res = (await apiFetch('/api/staff/import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    })) as { createdCount: number; updatedCount: number; staff: StaffMember[] };
    setData((prev) => (prev ? { ...prev, staff: res.staff } : prev));
    showToast(`Impor Excel pegawai: ${res.updatedCount} diperbarui, ${res.createdCount} ditambahkan.`);
  };

  const handleCreateLetter = async (
    letter: Omit<OfficialLetter, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'status'>
  ) => {
    const created = await apiFetch('/api/letters', {
      method: 'POST',
      body: JSON.stringify(letter),
    });
    setData((prev) => (prev ? { ...prev, letters: [created, ...prev.letters] } : prev));
    showToast('Surat berhasil disimpan ke arsip digital.');
  };

  const handleApproveLetter = async (id: string, status: 'Disetujui' | 'Ditolak', note?: string) => {
    const updated = await apiFetch(`/api/letters/${id}/approve`, {
      method: 'PATCH',
      body: JSON.stringify({ status, catatanPersetujuan: note }),
    });
    setData((prev) =>
      prev
        ? { ...prev, letters: prev.letters.map((l) => (l.id === id ? updated : l)) }
        : prev
    );
    showToast(`Status surat diperbarui: ${status}.`);
  };

  const handleSignLetter = async (
    id: string,
    signature: NonNullable<OfficialLetter['digitalSignature']>
  ) => {
    const updated = await apiFetch(`/api/letters/${id}/sign`, {
      method: 'PATCH',
      body: JSON.stringify({ digitalSignature: signature }),
    });
    setData((prev) =>
      prev
        ? { ...prev, letters: prev.letters.map((l) => (l.id === id ? updated : l)) }
        : prev
    );
    showToast('Tanda tangan digital tersertifikasi (TTE) berhasil disematkan.');
  };

  const handleDeleteLetter = async (id: string) => {
    const res = (await apiFetch(`/api/letters/${id}`, { method: 'DELETE' })) as {
      pendingApproval?: boolean;
      message?: string;
    };
    if (res?.pendingApproval) {
      showToast(res.message || 'Permintaan hapus surat dikirim ke Admin untuk persetujuan.');
      await loadSnapshot();
      return;
    }
    setData((prev) =>
      prev ? { ...prev, letters: prev.letters.filter((l) => l.id !== id) } : prev
    );
    showToast('Surat berhasil dihapus dari arsip.');
  };

  const handleAddInventory = async (
    item: Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    const created = await apiFetch('/api/inventory', {
      method: 'POST',
      body: JSON.stringify(item),
    });
    setData((prev) => (prev ? { ...prev, inventory: [created, ...prev.inventory] } : prev));
    showToast('Barang inventaris dicatat.');
  };

  const handleImportInventory = async (
    rows: Array<Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'>>
  ) => {
    const res = (await apiFetch('/api/inventory/import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    })) as { createdCount: number; updatedCount: number; inventory: InventoryItem[] };
    setData((prev) => (prev ? { ...prev, inventory: res.inventory } : prev));
    showToast(`Impor Excel inventaris: ${res.updatedCount} diperbarui, ${res.createdCount} ditambahkan.`);
  };

  const handleDeleteInventory = async (id: string) => {
    const res = await apiFetch(`/api/inventory/${id}`, { method: 'DELETE' });
    if (handlePendingResponse(res)) return;
    setData((prev) =>
      prev ? { ...prev, inventory: prev.inventory.filter((item) => item.id !== id) } : prev
    );
    showToast('Barang inventaris dihapus.');
  };

  const handleAddFinance = async (
    entry: Omit<FinanceEntry, 'id' | 'createdAt' | 'updatedAt' | 'status'>
  ) => {
    const created = await apiFetch('/api/finance', {
      method: 'POST',
      body: JSON.stringify(entry),
    });
    setData((prev) => (prev ? { ...prev, finance: [created, ...prev.finance] } : prev));
    showToast('Transaksi keuangan dicatat.');
  };

  const handleImportFinance = async (
    rows: Array<Omit<FinanceEntry, 'id' | 'createdAt' | 'updatedAt' | 'status'>>
  ) => {
    const res = (await apiFetch('/api/finance/import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    })) as { createdCount: number; updatedCount: number; finance: FinanceEntry[] };
    setData((prev) => (prev ? { ...prev, finance: res.finance } : prev));
    showToast(`Impor Excel keuangan: ${res.updatedCount} diperbarui, ${res.createdCount} ditambahkan.`);
  };

  const handleDeleteFinance = async (id: string) => {
    const res = await apiFetch(`/api/finance/${id}`, { method: 'DELETE' });
    if (handlePendingResponse(res)) return;
    setData((prev) =>
      prev ? { ...prev, finance: prev.finance.filter((f) => f.id !== id) } : prev
    );
    showToast('Transaksi keuangan dihapus.');
  };

  const handleRequestSensitiveAccess = async (params: {
    module: string;
    targetId: string;
    targetLabel: string;
    summary: string;
  }) => {
    const res = await apiFetch('/api/change-requests', {
      method: 'POST',
      body: JSON.stringify({
        type: 'SENSITIVE_ACCESS',
        ...params,
      }),
    });
    handlePendingResponse(res);
  };

  const handleResolveChangeRequest = async (
    id: string,
    decision: 'Disetujui' | 'Ditolak',
    reviewNote?: string
  ) => {
    await apiFetch(`/api/admin/change-requests/${id}/resolve`, {
      method: 'PATCH',
      body: JSON.stringify({ decision, reviewNote }),
    });
    await loadSnapshot();
    showToast(
      decision === 'Disetujui'
        ? 'Permintaan disetujui dan perubahan telah diterapkan.'
        : 'Permintaan telah ditolak.',
      {
        title: decision === 'Disetujui' ? 'Disetujui & Diterapkan' : 'Usulan Ditolak',
        variant: decision === 'Disetujui' ? 'success' : 'warning',
      }
    );
  };

  const handleCreateUser = async (payload: {
    name: string;
    email: string;
    role: UserRole;
    passcode?: string;
  }) => {
    const created = await apiFetch('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setData((prev) => (prev ? { ...prev, users: [...prev.users, created] } : prev));
    showToast(`Pengguna ${created.email} ditambahkan.`);
  };

  const handleUpdateUserRole = async (id: string, role: UserRole, active: boolean) => {
    const updated = await apiFetch(`/api/admin/users/${id}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role, active }),
    });
    setData((prev) =>
      prev ? { ...prev, users: prev.users.map((u) => (u.id === id ? updated : u)) } : prev
    );
    showToast('Hak akses pengguna diperbarui.');
  };

  const handleSendWeeklyReport = async (recipientEmail?: string) => {
    const record = await apiFetch('/api/admin/weekly-report/send', {
      method: 'POST',
      body: JSON.stringify({ recipientEmail }),
    });
    setData((prev) =>
      prev ? { ...prev, weeklyReports: [record, ...prev.weeklyReports] } : prev
    );
    showToast(`Laporan mingguan diproses: ${record.deliveryStatus}`);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex print-app-shell">
      {/* Desktop & Tablet Sidebar */}
      <aside className="hidden md:flex md:flex-col w-56 lg:w-64 bg-white border-r border-slate-200 shrink-0 no-print">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-3">
          <SimpulSekolahIcon className="w-9 h-9 shrink-0" title="Logo Simpul Sekolah" />
          <div className="min-w-0">
            <span className="block text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              Simpul Sekolah
            </span>
            <span className="block text-[10px] text-slate-500 truncate">
              Manajemen Pendidikan Terpadu
            </span>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'surat' && pendingLetters.length > 0 && (
                  <span
                    className={`text-xs font-mono px-1.5 py-0.5 rounded ${
                      active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {pendingLetters.length}
                  </span>
                )}
                {item.id === 'monitor' && pendingChangeRequests.length > 0 && (
                  <span
                    className={`text-xs font-mono px-1.5 py-0.5 rounded ${
                      active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {pendingChangeRequests.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-1.5 text-xs text-slate-600">
          <div className="flex items-center gap-1.5 text-slate-800 font-medium">
            <Lock className="w-3.5 h-3.5 text-green-700 shrink-0" />
            <span>AES-256-GCM · Terisolasi</span>
          </div>
          <div className="truncate font-mono text-[11px] text-blue-900">
            Ruang: {session.user.schoolId || data?.schoolId || 'primary'}
          </div>
          <div className="truncate font-mono text-[11px] text-slate-500">
            {session.user.email} ({session.user.role})
          </div>
        </div>
      </aside>

      {/* Smartphone Drawer ("Lainnya") */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 bg-white h-full border-r border-slate-200 flex flex-col z-50">
            <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <SimpulSekolahIcon className="w-8 h-8 shrink-0" title="Logo Simpul Sekolah" />
                <span className="text-base font-bold text-slate-900 truncate">Simpul Sekolah</span>
              </div>
              <button
                type="button"
                aria-label="Tutup menu navigasi"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      activeTab === item.id
                        ? 'bg-blue-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-1.5 text-xs text-slate-600">
              <div className="flex items-center gap-1.5 text-slate-800 font-medium">
                <Lock className="w-3.5 h-3.5 text-green-700 shrink-0" />
                <span>AES-256-GCM · Terisolasi</span>
              </div>
              <div className="truncate font-mono text-[11px] text-blue-900">
                Ruang: {session.user.schoolId || data?.schoolId || 'primary'}
              </div>
              <div className="truncate font-mono text-[11px] text-slate-500">
                {session.user.email} ({session.user.role})
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 print-app-content">
        {/* Clean 3-Zone Top Bar (compact on smartphone, full search bar on tablet/desktop) */}
        <header className="h-14 md:h-16 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 shrink-0 no-print">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              aria-label="Buka menu navigasi"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 -ml-1.5 text-slate-600 hover:text-slate-900 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
              {navItems.find((i) => i.id === activeTab)?.label || 'Dasbor'}
            </h1>
          </div>

          <button
            type="button"
            aria-label="Cari siswa, surat, kegiatan"
            onClick={() => setSearchOpen(true)}
            className="flex items-center justify-center md:justify-start gap-2 p-2 md:px-3 md:py-1.5 border border-slate-200 bg-slate-50 hover:bg-slate-100 rounded-lg text-xs text-slate-600 md:w-64 lg:w-72 cursor-pointer shrink-0"
          >
            <Search className="w-4 h-4 md:w-3.5 md:h-3.5 text-slate-500 md:text-slate-400 shrink-0" />
            <span className="hidden md:inline truncate">Cari siswa, surat, kegiatan...</span>
            <span className="hidden lg:inline ml-auto font-mono text-[10px] text-slate-400">
              Ctrl+K
            </span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              type="button"
              aria-label="Buka pusat notifikasi"
              onClick={() => setNotifCenterOpen(true)}
              className="relative p-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer transition-colors"
            >
              <Bell className="w-4 h-4" />
              {pendingApprovalsCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-600 text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                  {pendingApprovalsCount > 9 ? '9+' : pendingApprovalsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-label="Keluar dari aplikasi"
              onClick={() => {
                setSession(null);
                setData(null);
                setActiveTab('dashboard');
              }}
              className="inline-flex items-center gap-1.5 p-2 md:px-3 md:py-1.5 border border-slate-300 text-xs font-medium text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-4 h-4 md:w-3.5 md:h-3.5" />
              <span className="hidden md:inline">Keluar</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-5 md:p-6 pb-20 md:pb-6 max-w-7xl w-full mx-auto print-app-main">
          {!data ? (
            <div className="space-y-4">
              <div className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse"
                  />
                ))}
              </div>
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardHome
                  data={data}
                  role={session.user.role}
                  onNavigate={setActiveTab}
                  onOpenStudentSummary={() => {
                    setStudentSubTab('summary');
                    setActiveTab('siswa');
                  }}
                />
              )}
              {activeTab === 'sekolah' && (
                <SchoolDataModule
                  school={data.school}
                  schoolId={session.user.schoolId || data.schoolId || 'primary'}
                  role={session.user.role}
                  authToken={session.token}
                  githubSyncStatus={githubSyncStatus}
                  onGitHubSyncUpdated={setGithubSyncStatus}
                  onSaveSchool={handleSaveSchool}
                />
              )}
              {activeTab === 'siswa' && (
                <StudentDataModule
                  students={data.students}
                  school={data.school}
                  role={session.user.role}
                  authToken={session.token}
                  activeSubTab={studentSubTab}
                  onSubTabChange={setStudentSubTab}
                  onAddStudent={handleAddStudent}
                  onDeleteStudent={handleDeleteStudent}
                  onImportStudents={handleImportStudents}
                  onRequestSensitiveAccess={handleRequestSensitiveAccess}
                />
              )}
              {activeTab === 'pegawai' && (
                <StaffDataModule
                  staff={data.staff}
                  role={session.user.role}
                  authToken={session.token}
                  onAddStaff={handleAddStaff}
                  onDeleteStaff={handleDeleteStaff}
                  onImportStaff={handleImportStaff}
                  onRequestSensitiveAccess={handleRequestSensitiveAccess}
                />
              )}
              {activeTab === 'surat' && (
                <LettersModule
                  letters={data.letters}
                  school={data.school}
                  students={data.students}
                  staff={data.staff}
                  role={session.user.role}
                  userEmail={session.user.email}
                  userName={session.user.name}
                  onCreateLetter={handleCreateLetter}
                  onApproveLetter={handleApproveLetter}
                  onSignLetter={handleSignLetter}
                  onDeleteLetter={handleDeleteLetter}
                  onUpdateSchool={handleSaveSchool}
                />
              )}
              {activeTab === 'inventaris' && (
                <InventoryModule
                  inventory={data.inventory}
                  role={session.user.role}
                  onAddInventory={handleAddInventory}
                  onImportInventory={handleImportInventory}
                  onDeleteInventory={handleDeleteInventory}
                />
              )}
              {activeTab === 'keuangan' && (
                <FinanceModule
                  finance={data.finance}
                  school={data.school}
                  role={session.user.role}
                  onAddFinance={handleAddFinance}
                  onImportFinance={handleImportFinance}
                  onDeleteFinance={handleDeleteFinance}
                />
              )}
              {activeTab === 'monitor' && (
                <AdminMonitorModule
                  auditLogs={data.auditLogs}
                  users={data.users}
                  weeklyReports={data.weeklyReports}
                  changeRequests={data.changeRequests || []}
                  role={session.user.role}
                  currentUserEmail={session.user.email}
                  sseConnected={sseConnected}
                  onCreateUser={handleCreateUser}
                  onUpdateUserRole={handleUpdateUserRole}
                  onSendWeeklyReport={handleSendWeeklyReport}
                  onResolveChangeRequest={handleResolveChangeRequest}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Smartphone Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Navigasi utama smartphone"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 flex items-center justify-around px-1 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))] no-print"
      >
        {(
          [
            { id: 'dashboard', label: 'Dasbor' },
            { id: 'siswa', label: 'Siswa' },
            { id: 'surat', label: 'Surat' },
            { id: 'keuangan', label: 'Keuangan' },
          ] as const
        ).map((tab) => {
          const item = navItems.find((n) => n.id === tab.id);
          if (!item) return null;
          const Icon = item.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 flex-1 py-1 rounded-lg text-[10px] font-medium cursor-pointer ${
                active ? 'text-blue-900 font-semibold' : 'text-slate-500'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{tab.label}</span>
              {tab.id === 'surat' && pendingLetters.length > 0 && (
                <span className="absolute top-0 right-1/4 min-w-[14px] h-[14px] px-1 rounded-full bg-amber-600 text-white text-[9px] font-mono font-semibold flex items-center justify-center">
                  {pendingLetters.length > 9 ? '9+' : pendingLetters.length}
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className={`flex flex-col items-center justify-center gap-0.5 flex-1 py-1 rounded-lg text-[10px] font-medium cursor-pointer ${
            ['sekolah', 'pegawai', 'inventaris', 'monitor'].includes(activeTab)
              ? 'text-blue-900 font-semibold'
              : 'text-slate-500'
          }`}
        >
          <Menu className="w-4 h-4 shrink-0" />
          <span>Lainnya</span>
        </button>
      </nav>

      {searchOpen && data && (
        <QuickSearchPalette
          query={searchQuery}
          onQueryChange={setSearchQuery}
          data={data}
          onSelectTab={setActiveTab}
          onClose={() => setSearchOpen(false)}
        />
      )}

      <NotificationCenterModal
        open={notifCenterOpen}
        onClose={() => setNotifCenterOpen(false)}
        pendingLetters={pendingLetters}
        changeRequests={data?.changeRequests || []}
        isAdmin={session.user.role === 'admin'}
        recentLogs={data?.auditLogs || []}
        onNavigateTab={setActiveTab}
      />

      <NotificationPopupModal
        notification={activeNotification}
        onClose={() => setActiveNotification(null)}
      />
    </div>
  );
}
