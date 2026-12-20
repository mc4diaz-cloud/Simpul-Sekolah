import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  busy?: boolean;
  destructive?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Ya, Lanjutkan',
  cancelLabel = 'Batal',
  busy = false,
  destructive = true,
}) => {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={title}
      subtitle="Mohon periksa kembali sebelum melanjutkan."
      icon={
        <AlertTriangle
          className={`w-4 h-4 ${destructive ? 'text-red-700' : 'text-amber-700'}`}
        />
      }
      size="sm"
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60 transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-60 transition-colors ${
              destructive
                ? 'bg-red-700 hover:bg-red-800'
                : 'bg-blue-900 hover:bg-blue-800'
            }`}
          >
            {busy ? 'Memproses...' : confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-sm text-slate-700 leading-relaxed">{message}</p>
    </ModalDialog>
  );
};
