import React, { useState } from 'react';
import {
  Activity,
  MapPin,
  Mail,
  ShieldAlert,
  UserPlus,
  Send,
  CheckCircle2,
  XCircle,
  ClipboardCheck,
  ArrowRight,
} from 'lucide-react';
import type {
  AuditLogEntry,
  ChangeRequest,
  UserAccount,
  UserRole,
  WeeklyReportRecord,
} from '../types/school';
import { sanitizeExternalUrl } from '../utils/schoolLogic';
import { ModalSelect } from './ui/ModalSelect';

interface AdminMonitorModuleProps {
  auditLogs: AuditLogEntry[];
  users: UserAccount[];
  weeklyReports: WeeklyReportRecord[];
  changeRequests: ChangeRequest[];
  role: UserRole;
  currentUserEmail?: string;
  sseConnected: boolean;
  onCreateUser: (payload: {
    name: string;
    email: string;
    role: UserRole;
    passcode?: string;
  }) => Promise<void>;
  onUpdateUserRole: (id: string, role: UserRole, active: boolean) => Promise<void>;
  onSendWeeklyReport: (recipientEmail?: string) => Promise<void>;
  onResolveChangeRequest: (
    id: string,
    decision: 'Disetujui' | 'Ditolak',
    reviewNote?: string
  ) => Promise<void>;
}

export const AdminMonitorModule: React.FC<AdminMonitorModuleProps> = ({
  auditLogs,
  users,
  weeklyReports,
  changeRequests,
  role,
  currentUserEmail = '',
  sseConnected,
  onCreateUser,
  onUpdateUserRole,
  onSendWeeklyReport,
  onResolveChangeRequest,
}) => {
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'ALLOWED' | 'BLOCKED' | 'ALERT'>('ALL');
  const [recipientEmail, setRecipientEmail] = useState(currentUserEmail);
  const [sendingReport, setSendingReport] = useState(false);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Add user form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('operator');
  const [newPass, setNewPass] = useState('');
  const [userFormError, setUserFormError] = useState('');
  const [addingUser, setAddingUser] = useState(false);

  if (role !== 'admin') {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <h2 className="text-base font-bold text-slate-900">Akses Khusus Kepala Sekolah / Admin</h2>
        <p className="text-sm text-slate-600 mt-1">
          Pemantauan real-time lokasi pengguna, pemblokiran akses, dan laporan mingguan hanya tersedia untuk peran Admin.
        </p>
      </div>
    );
  }

  const filteredLogs = auditLogs.filter((l) =>
    filterStatus === 'ALL' ? true : l.status === filterStatus
  );

  const blockedCount = auditLogs.filter((l) => l.status === 'BLOCKED').length;

  const handleDispatchReport = async () => {
    setSendingReport(true);
    try {
      await onSendWeeklyReport(recipientEmail);
    } finally {
      setSendingReport(false);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newEmail.trim() || addingUser) return;
    if (newPass.length > 0 && newPass.length < 6) {
      setUserFormError('Sandi awal minimal 6 karakter.');
      return;
    }
    setUserFormError('');
    setAddingUser(true);
    try {
      await onCreateUser({
        name: newName,
        email: newEmail,
        role: newRole,
        passcode: newPass || undefined,
      });
      setNewName('');
      setNewEmail('');
      setNewPass('');
    } catch (err) {
      setUserFormError(
        err instanceof Error && err.message
          ? err.message
          : 'Gagal menambahkan pengguna. Periksa kembali data yang diisi.'
      );
    } finally {
      setAddingUser(false);
    }
  };

  const pendingRequests = changeRequests.filter((r) => r.status === 'Menunggu');
  const resolvedRequests = changeRequests.filter((r) => r.status !== 'Menunggu').slice(0, 8);

  const handleResolve = async (id: string, decision: 'Disetujui' | 'Ditolak') => {
    setProcessingId(id);
    try {
      await onResolveChangeRequest(id, decision, reviewNotes[id]);
      setReviewNotes((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Approval Queue for Sensitive Changes & Deletions */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <ClipboardCheck className="w-5 h-5 text-blue-900 shrink-0" />
              <span>Antrean Persetujuan Perubahan &amp; Hapus Data</span>
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Usulan perubahan profil sekolah, penghapusan data, dan permintaan akses data sensitif dari guru/pegawai menunggu tinjauan Admin/Kepala Sekolah.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums font-semibold text-amber-800 whitespace-nowrap shrink-0">
            {pendingRequests.length} Menunggu
          </span>
        </div>

        {pendingRequests.length === 0 ? (
          <div className="p-5 text-xs text-slate-500">
            Tidak ada antrean usulan perubahan atau penghapusan saat ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {pendingRequests.map((reqItem) => {
              const isBusy = processingId === reqItem.id;
              return (
                <div key={reqItem.id} className="p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900">
                        {reqItem.targetLabel}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">{reqItem.summary}</div>
                      <div className="text-[11px] text-slate-500 mt-1 font-mono">
                        {reqItem.module} · Diajukan oleh {reqItem.requestedByName} ({reqItem.requestedByEmail}, {reqItem.requestedByRole}) ·{' '}
                        {new Date(reqItem.requestedAt).toLocaleString('id-ID')}
                      </div>
                    </div>
                  </div>

                  {reqItem.diff && reqItem.diff.length > 0 && (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                      {reqItem.diff.map((d, idx) => (
                        <div
                          key={`${reqItem.id}-diff-${idx}`}
                          className="px-3 py-2 grid grid-cols-1 md:grid-cols-12 gap-2 items-center"
                        >
                          <span className="md:col-span-3 font-medium text-slate-700">
                            {d.label || d.field}
                          </span>
                          <div className="md:col-span-9 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                            <span className="text-slate-500 break-all">{d.before}</span>
                            <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="text-blue-900 font-semibold break-all">{d.after}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={reviewNotes[reqItem.id] || ''}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [reqItem.id]: e.target.value }))
                      }
                      placeholder="Catatan keputusan Admin (opsional)"
                      className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleResolve(reqItem.id, 'Disetujui')}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isBusy ? 'Memproses...' : 'Setujui & Terapkan'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleResolve(reqItem.id, 'Ditolak')}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white border border-red-300 text-red-700 text-xs font-semibold rounded-lg hover:bg-red-50 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Tolak
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {resolvedRequests.length > 0 && (
          <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-3 space-y-2">
            <div className="text-[11px] font-semibold text-slate-500">
              Riwayat Keputusan Terbaru
            </div>
            <div className="divide-y divide-slate-200/80 text-xs">
              {resolvedRequests.map((r) => (
                <div key={r.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div className="min-w-0">
                    <span className="font-medium text-slate-800">{r.targetLabel}</span>
                    <span className="text-slate-500"> · {r.module} · {r.requestedByName}</span>
                    {r.reviewNote && (
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Catatan: {r.reviewNote}
                      </div>
                    )}
                  </div>
                  <span
                    className={`font-mono text-[11px] font-semibold whitespace-nowrap ${
                      r.status === 'Disetujui' ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {r.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Live Stream & Weekly Email Dispatch Header */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 print-grid-12">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5 print-col-7 print-avoid-break">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Activity className="w-5 h-5 text-blue-900 shrink-0" />
                <span>Pemantauan Aktivitas Real-Time</span>
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Mencatat setiap koordinat lokasi, login, aksi pengguna, dan memblokir otomatis akun yang menolak izin.
              </p>
            </div>
            <div className="inline-flex items-center gap-2 text-xs font-mono whitespace-nowrap shrink-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  sseConnected ? 'bg-green-600' : 'bg-amber-500'
                }`}
              />
              <span className="text-slate-700">
                {sseConnected ? 'STREAM AKTIF' : 'MENGHUBUNGKAN'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-slate-200 border-t border-slate-200 pt-4">
            <div className="pr-3">
              <div className="text-[11px] text-slate-500">Total Log Tercatat</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {auditLogs.length}
              </div>
            </div>
            <div className="px-3">
              <div className="text-[11px] text-slate-500">Akses Diblokir</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-0.5">
                {blockedCount}
              </div>
            </div>
            <div className="pl-3">
              <div className="text-[11px] text-slate-500">Pengguna Terdaftar</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                {users.length}
              </div>
            </div>
          </div>
        </div>

        {/* Automated Weekly Email Report */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-3 print-col-5 print-avoid-break">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Mail className="w-4 h-4 text-blue-900" />
            Laporan Aktivitas Mingguan ke Email Admin
          </h3>
          <p className="text-xs text-slate-600">
            Dikirim otomatis setiap 7 hari ke email Admin, atau kirim manual kapan saja untuk audit segera.
          </p>
          <div className="flex gap-2">
            <input
              type="email"
              value={recipientEmail}
              onChange={(e) => setRecipientEmail(e.target.value)}
              placeholder="admin@gmail.com"
              className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <button
              type="button"
              onClick={handleDispatchReport}
              disabled={sendingReport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-900 text-white text-xs font-medium rounded-lg hover:bg-blue-800 cursor-pointer whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              {sendingReport ? 'Mengirim...' : 'Kirim Laporan'}
            </button>
          </div>
          {weeklyReports[0] && (
            <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
              <div className="font-semibold text-slate-800">
                Laporan Terakhir · {weeklyReports[0].deliveryStatus}
              </div>
              <pre className="text-[11px] text-slate-600 whitespace-pre-wrap font-mono">
                {weeklyReports[0].summaryText}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Real-Time Audit Stream Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900">
            Aliran Log Lokasi, Login & Aksi Pengguna (Hash-Chained)
          </h3>
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
            {(['ALL', 'ALLOWED', 'BLOCKED', 'ALERT'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setFilterStatus(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  filterStatus === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {/* Smartphone Card List */}
        <div className="md:hidden divide-y divide-slate-100 max-h-96 overflow-y-auto print-mobile-only">
          {filteredLogs.map((log) => (
            <div key={log.id} className="p-4 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-800 truncate">
                  {log.action} · {log.module}
                </span>
                <span
                  className={`font-mono font-semibold shrink-0 ${
                    log.status === 'BLOCKED'
                      ? 'text-red-700'
                      : log.status === 'ALERT'
                      ? 'text-amber-700'
                      : 'text-green-700'
                  }`}
                >
                  {log.status}
                </span>
              </div>
              <div className="text-slate-600">{log.detail}</div>
              <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                <span className="truncate">{log.userEmail} ({log.role})</span>
                <span className="font-mono">{new Date(log.timestamp).toLocaleString('id-ID')}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                {log.location ? (
                  <a
                    href={sanitizeExternalUrl(
                      `https://www.google.com/maps?q=${log.location.latitude},${log.location.longitude}`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-900 hover:underline"
                  >
                    <MapPin className="w-3 h-3" />
                    {log.location.latitude}, {log.location.longitude}
                  </a>
                ) : (
                  <span className="text-red-700 inline-flex items-center gap-1">
                    <ShieldAlert className="w-3 h-3" />
                    Lokasi Ditolak
                  </span>
                )}
                <span className="text-slate-400">IP: {log.ipAddress}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop & Tablet Table */}
        <div className="hidden md:block overflow-x-auto max-h-96 print-desktop-only">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Waktu</th>
                <th className="py-2.5 px-4">Pengguna · Peran</th>
                <th className="py-2.5 px-4">Aksi & Detail</th>
                <th className="py-2.5 px-4">Lokasi GPS & IP</th>
                <th className="py-2.5 px-4">Status · Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleString('id-ID')}
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-slate-900">{log.userEmail}</div>
                    <div className="text-slate-500">{log.role}</div>
                  </td>
                  <td className="py-2.5 px-4 max-w-md">
                    <div className="font-semibold text-slate-800">
                      {log.action} · {log.module}
                    </div>
                    <div className="text-slate-600">{log.detail}</div>
                  </td>
                  <td className="py-2.5 px-4">
                    {log.location ? (
                      <a
                        href={sanitizeExternalUrl(
                          `https://www.google.com/maps?q=${log.location.latitude},${log.location.longitude}`
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-blue-900 hover:underline"
                      >
                        <MapPin className="w-3 h-3" />
                        {log.location.latitude}, {log.location.longitude}
                      </a>
                    ) : (
                      <span className="text-red-700 font-medium inline-flex items-center gap-1">
                        <ShieldAlert className="w-3 h-3" />
                        Lokasi Ditolak
                      </span>
                    )}
                    <div className="text-[11px] font-mono text-slate-400">IP: {log.ipAddress}</div>
                  </td>
                  <td className="py-2.5 px-4 font-mono">
                    <div
                      className={`font-semibold ${
                        log.status === 'BLOCKED'
                          ? 'text-red-700'
                          : log.status === 'ALERT'
                          ? 'text-amber-700'
                          : 'text-green-700'
                      }`}
                    >
                      {log.status}
                    </div>
                    <div className="text-[10px] text-slate-400">{log.entryHash.slice(0, 12)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* RBAC User Management */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Manajemen Hak Akses Pengguna (RBAC)
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Atur peran akses berbeda untuk Kepala Sekolah (Admin), Operator Dapodik/TU, Bendahara, dan Guru.
          </p>
        </div>

        <form onSubmit={handleAddUser} className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <input
            type="text"
            required
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nama Lengkap"
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <input
            type="email"
            required
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="Email Google"
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <ModalSelect
            modalTitle="Pilih Peran Pengguna Baru"
            value={newRole}
            triggerSize="sm"
            onChange={(val) => setNewRole(val as UserRole)}
            options={[
              {
                value: 'operator',
                label: 'Operator Dapodik / TU',
                description: 'Mengelola data siswa, pegawai, surat, dan inventaris.',
              },
              {
                value: 'bendahara',
                label: 'Bendahara Sekolah',
                description: 'Mengelola transaksi keuangan, BOS, dan inventaris.',
              },
              {
                value: 'guru',
                label: 'Guru / Wali Kelas',
                description: 'Akses terbatas tanpa buku kas keuangan sekolah.',
              },
              {
                value: 'admin',
                label: 'Admin / Kepala Sekolah',
                description: 'Akses penuh termasuk monitor keamanan dan persetujuan.',
              },
            ]}
          />
          <input
            type="password"
            minLength={6}
            value={newPass}
            onChange={(e) => {
              setNewPass(e.target.value);
              if (userFormError) setUserFormError('');
            }}
            placeholder="Sandi awal (min. 6)"
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
          <button
            type="submit"
            disabled={addingUser}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            {addingUser ? 'Menambahkan...' : 'Tambah Pengguna'}
          </button>
          {userFormError && (
            <p role="alert" className="md:col-span-5 text-xs text-red-700">
              {userFormError}
            </p>
          )}
        </form>

        <div className="divide-y divide-slate-100 border-t border-slate-200">
          {users.map((u) => (
            <div key={u.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-slate-900">{u.name}</div>
                <div className="text-xs font-mono text-slate-500">{u.email}</div>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="w-32">
                  <ModalSelect
                    ariaLabel={`Peran untuk ${u.email}`}
                    modalTitle={`Ubah Peran: ${u.name}`}
                    modalSubtitle={u.email}
                    value={u.role}
                    triggerSize="sm"
                    onChange={(val) => onUpdateUserRole(u.id, val as UserRole, u.active)}
                    options={[
                      { value: 'admin', label: 'Admin' },
                      { value: 'operator', label: 'Operator' },
                      { value: 'bendahara', label: 'Bendahara' },
                      { value: 'guru', label: 'Guru' },
                    ]}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateUserRole(u.id, u.role, !u.active)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                    u.active
                      ? 'border-green-200 bg-green-50 text-green-800'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {u.active ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
