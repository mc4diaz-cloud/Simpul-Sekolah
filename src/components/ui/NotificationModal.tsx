import React from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Info,
  XCircle,
  Bell,
  FileSignature,
  ArrowRight,
  Clock,
  ClipboardCheck,
} from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import type { AuditLogEntry, ChangeRequest, OfficialLetter } from '../../types/school';

export type NotificationVariant = 'success' | 'info' | 'warning' | 'error';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  variant: NotificationVariant;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
  timestamp: string;
}

export function inferNotificationMeta(message: string): {
  title: string;
  variant: NotificationVariant;
} {
  const lower = message.toLowerCase();
  if (
    lower.includes('gagal') ||
    lower.includes('ditolak') ||
    lower.includes('salah') ||
    lower.includes('kesalahan') ||
    lower.includes('error')
  ) {
    return { title: 'Perlu Perhatian', variant: 'error' };
  }
  if (lower.includes('hapus') || lower.includes('peringatan') || lower.includes('diblokir')) {
    return { title: 'Pemberitahuan Penting', variant: 'warning' };
  }
  return { title: 'Berhasil Diproses', variant: 'success' };
}

const VARIANT_CONFIG: Record<
  NotificationVariant,
  { icon: React.ComponentType<{ className?: string }>; iconColor: string; label: string }
> = {
  success: { icon: CheckCircle2, iconColor: 'text-emerald-700', label: 'Selesai' },
  info: { icon: Info, iconColor: 'text-blue-900', label: 'Informasi' },
  warning: { icon: AlertTriangle, iconColor: 'text-amber-700', label: 'Peringatan' },
  error: { icon: XCircle, iconColor: 'text-red-700', label: 'Kendala' },
};

interface NotificationPopupModalProps {
  notification: AppNotification | null;
  onClose: () => void;
}

export const NotificationPopupModal: React.FC<NotificationPopupModalProps> = ({
  notification,
  onClose,
}) => {
  if (!notification) return null;
  const cfg = VARIANT_CONFIG[notification.variant];
  const Icon = cfg.icon;

  return (
    <ModalDialog
      open={Boolean(notification)}
      onClose={onClose}
      title={notification.title}
      subtitle={`${cfg.label} · ${new Date(notification.timestamp).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      })}`}
      icon={<Icon className={`w-5 h-5 ${cfg.iconColor}`} />}
      size="sm"
      closeLabel="Tutup notifikasi"
      footer={
        <>
          {notification.actionLabel && notification.onAction && (
            <button
              type="button"
              onClick={() => {
                notification.onAction?.();
                onClose();
              }}
              className="px-4 py-2 text-xs font-medium text-blue-900 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer transition-colors"
            >
              {notification.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-xs font-semibold text-white bg-blue-900 rounded-lg hover:bg-blue-800 cursor-pointer transition-colors"
          >
            Mengerti
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-800 leading-relaxed">{notification.message}</p>
        {notification.detail && (
          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3 font-mono leading-relaxed">
            {notification.detail}
          </p>
        )}
      </div>
    </ModalDialog>
  );
};

interface NotificationCenterModalProps {
  open: boolean;
  onClose: () => void;
  pendingLetters: OfficialLetter[];
  changeRequests?: ChangeRequest[];
  isAdmin?: boolean;
  recentLogs: AuditLogEntry[];
  onNavigateTab: (tab: string) => void;
}

export const NotificationCenterModal: React.FC<NotificationCenterModalProps> = ({
  open,
  onClose,
  pendingLetters,
  changeRequests = [],
  isAdmin = false,
  recentLogs,
  onNavigateTab,
}) => {
  const pendingChanges = changeRequests.filter((r) => r.status === 'Menunggu');
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Pusat Notifikasi"
      subtitle="Ringkasan persetujuan surat dan aktivitas terbaru."
      icon={<Bell className="w-4 h-4 text-blue-900" />}
      size="lg"
      closeLabel="Tutup pusat notifikasi"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-xs font-semibold text-white bg-blue-900 rounded-lg hover:bg-blue-800 cursor-pointer transition-colors"
        >
          Tutup
        </button>
      }
    >
      <div className="space-y-6">
        {/* Approval Requests Section */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-500">
              {isAdmin
                ? `Antrean Persetujuan Perubahan & Hapus (${pendingChanges.length})`
                : `Status Usulan Perubahan Anda (${changeRequests.length})`}
            </h3>
            {isAdmin && pendingChanges.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onNavigateTab('monitor');
                  onClose();
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-900 hover:underline cursor-pointer"
              >
                Buka Monitor Admin
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {(isAdmin ? pendingChanges : changeRequests).length === 0 ? (
            <div className="border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-500">
              {isAdmin
                ? 'Tidak ada usulan perubahan atau penghapusan yang menunggu persetujuan.'
                : 'Belum ada usulan perubahan atau permintaan akses yang diajukan.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {(isAdmin ? pendingChanges : changeRequests).slice(0, 5).map((reqItem) => (
                <div
                  key={reqItem.id}
                  className="px-4 py-3 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <ClipboardCheck
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        reqItem.status === 'Menunggu'
                          ? 'text-amber-700'
                          : reqItem.status === 'Disetujui'
                            ? 'text-emerald-700'
                            : 'text-red-700'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {reqItem.targetLabel}
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5">{reqItem.summary}</div>
                      {reqItem.reviewNote && (
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Catatan Admin: {reqItem.reviewNote}
                        </div>
                      )}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                      reqItem.status === 'Menunggu'
                        ? 'text-amber-700'
                        : reqItem.status === 'Disetujui'
                          ? 'text-emerald-700'
                          : 'text-red-700'
                    }`}
                  >
                    {reqItem.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Pending Letters Section */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-500">
              Menunggu Persetujuan Surat ({pendingLetters.length})
            </h3>
            {pendingLetters.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onNavigateTab('surat');
                  onClose();
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-900 hover:underline cursor-pointer"
              >
                Buka Surat &amp; Arsip
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {pendingLetters.length === 0 ? (
            <div className="border border-slate-200 rounded-xl px-4 py-4 text-xs text-slate-500">
              Seluruh surat keluar sudah diproses. Tidak ada antrean persetujuan saat ini.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {pendingLetters.slice(0, 5).map((letter) => (
                <button
                  key={letter.id}
                  type="button"
                  onClick={() => {
                    onNavigateTab('surat');
                    onClose();
                  }}
                  className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-start justify-between gap-3 cursor-pointer transition-colors"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <FileSignature className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        {letter.perihal}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 font-mono truncate">
                        {letter.nomorSurat} · {letter.tanggalSurat}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-medium text-amber-700 whitespace-nowrap shrink-0">
                    Perlu Tinjau
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Recent Activity */}
        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold text-slate-500">Aktivitas Terbaru</h3>
          {recentLogs.length === 0 ? (
            <div className="border border-slate-200 rounded-xl px-4 py-4 text-xs text-slate-500">
              Belum ada aktivitas terbaru yang tercatat.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {recentLogs.slice(0, 6).map((log) => (
                <div key={log.id} className="px-4 py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900">{log.detail}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {log.module} · {log.userName}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 whitespace-nowrap shrink-0">
                    <Clock className="w-3 h-3" />
                    {new Date(log.timestamp).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </ModalDialog>
  );
};
