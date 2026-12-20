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
      if (res.status === 401 || res.status === 403) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Akses ditolak.');
      }
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Terjadi kesalahan server.');
      }
      return res.json();
    },
    [session]
  );

  const loadSnapshot = useCallback(async () => {
    if (!session) return;
    try {
      const snapshot = (await apiFetch('/api/data/snapshot')) as SchoolDatabaseSnapshot;
      setData(snapshot);
      // Maintain encrypted offline backup in localStorage using AES-256-GCM
      encryptPayloadAES256(JSON.stringify(snapshot), session.token.slice(0, 24))
        .then((encrypted) => {
          localStorage.setItem(`simpul_sekolah_enc_backup_${session.user.id}`, encrypted);
        })
        .catch(() => {});
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat data.');
    }
  }, [session, apiFetch]);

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
  const pendingApprovalsCount = pendingLetters.length;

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
    {
      id: 'keuangan',
      label: session.user.role === 'guru' ? 'Cek Aturan BOS' : 'Keuangan & Aturan BOS',
      icon: Wallet,
      visible: true,
    },
    { id: 'monitor', label: 'Monitor Admin', icon: Shield, visible: session.user.role === 'admin' },
  ].filter((item) => item.visible);

  const handleSaveSchool = async (updated: SchoolProfile) => {
    const res = await apiFetch('/api/school', {
      method: 'PUT',
      body: JSON.stringify(updated),
    });
    setData((prev) => (prev ? { ...prev, school: res } : prev));
    showToast('Profil & kop surat sekolah diperbarui.');
  };

  const handleAddStudent = async (student: Omit<Student, 'id' | 'createdAt' | 'updatedAt'>) => {
    const created = await apiFetch('/api/students', {
      method: 'POST',
      body: JSON.stringify(student),
    });
    setData((prev) => (prev ? { ...prev, students: [created, ...prev.students] } : prev));
    showToast('Data siswa ditambahkan & terenkripsi.');
  };

  const handleDeleteStudent = async (id: string) => {
    await apiFetch(`/api/students/${id}`, { method: 'DELETE' });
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
    await apiFetch(`/api/staff/${id}`, { method: 'DELETE' });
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
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-white border-r border-slate-200 shrink-0">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-3">
          <img
            src="/src/assets/images/school_emblem_bali_1797560284304.jpg"
            alt="Logo Simpul Sekolah"
            referrerPolicy="no-referrer"
            className="w-9 h-9 object-contain shrink-0"
          />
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
                {item.id === 'surat' && pendingApprovalsCount > 0 && (
                  <span
                    className={`text-xs font-mono px-1.5 py-0.5 rounded ${
                      active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {pendingApprovalsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2 text-xs text-slate-600">
          <div className="flex items-center gap-1.5 text-slate-800 font-medium">
            <Lock className="w-3.5 h-3.5 text-green-700 shrink-0" />
            <span>AES-256-GCM · Lokasi Aktif</span>
          </div>
          <div className="truncate font-mono text-[11px] text-slate-500">
            {session.user.email} ({session.user.role})
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 bg-white h-full border-r border-slate-200 flex flex-col z-50">
            <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
              <span className="text-base font-bold text-slate-900">Simpul Sekolah</span>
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
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Buka menu navigasi"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
              {navItems.find((i) => i.id === activeTab)?.label || 'Dasbor'}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="flex items-center gap-2 px-3 py-1.5 border border-slate-200 bg-slate-50 hover:bg-slate-100 rounded-lg text-xs text-slate-600 w-44 sm:w-72 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">Cari siswa, surat, kegiatan...</span>
            <span className="hidden sm:inline ml-auto font-mono text-[10px] text-slate-400">
              Ctrl+K
            </span>
          </button>

          <div className="flex items-center gap-3 shrink-0">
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
              onClick={() => {
                setSession(null);
                setData(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 text-xs font-medium text-slate-700 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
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
                />
              )}
              {activeTab === 'inventaris' && (
                <InventoryModule
                  inventory={data.inventory}
                  role={session.user.role}
                  onAddInventory={handleAddInventory}
                  onImportInventory={handleImportInventory}
                />
              )}
              {activeTab === 'keuangan' && (
                <FinanceModule
                  finance={data.finance}
                  school={data.school}
                  role={session.user.role}
                  onAddFinance={handleAddFinance}
                  onImportFinance={handleImportFinance}
                />
              )}
              {activeTab === 'monitor' && (
                <AdminMonitorModule
                  auditLogs={data.auditLogs}
                  users={data.users}
                  weeklyReports={data.weeklyReports}
                  role={session.user.role}
                  sseConnected={sseConnected}
                  onCreateUser={handleCreateUser}
                  onUpdateUserRole={handleUpdateUserRole}
                  onSendWeeklyReport={handleSendWeeklyReport}
                />
              )}
            </>
          )}
        </main>
      </div>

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
