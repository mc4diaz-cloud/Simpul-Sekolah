import React, { useMemo, useState } from 'react';
import {
  PlusCircle,
  FileSpreadsheet,
  Printer,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  BookOpenCheck,
  Wallet,
  Trash2,
} from 'lucide-react';
import type { FinanceEntry, SchoolProfile, UserRole, PaperSize } from '../types/school';
import {
  calculateFinanceSummary,
  deriveSchoolShortCode,
  formatRupiah,
  generateDocumentReferenceCode,
} from '../utils/schoolLogic';
import { exportToExcel, exportFinanceReportToPDF } from '../utils/exportEngine';
import { ExcelImportButton } from './ExcelImportButton';
import { parseFinanceExcelRows, type ImportedFinanceRow } from '../utils/importEngine';
import { evaluateBosExpense } from '../utils/bosCompliance';
import { BosCompliancePanel } from './BosCompliancePanel';
import { ModalSelect } from './ui/ModalSelect';
import { ConfirmDialog } from './ui/ConfirmDialog';

interface FinanceModuleProps {
  finance: FinanceEntry[];
  school: SchoolProfile;
  role: UserRole;
  onAddFinance: (entry: Omit<FinanceEntry, 'id' | 'createdAt' | 'updatedAt' | 'status'>) => Promise<void>;
  onImportFinance?: (rows: ImportedFinanceRow[]) => Promise<void>;
  onDeleteFinance?: (id: string) => Promise<void>;
}

export const FinanceModule: React.FC<FinanceModuleProps> = ({
  finance,
  school,
  role,
  onAddFinance,
  onImportFinance,
  onDeleteFinance,
}) => {
  const canInspectLedger = true;
  const canEdit = true;
  const isAdmin = role === 'admin';

  const [subTab, setSubTab] = useState<'ledger' | 'compliance'>('ledger');
  const [pendingDelete, setPendingDelete] = useState<FinanceEntry | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [tanggal, setTanggal] = useState(() => new Date().toISOString().slice(0, 10));
  const [kodeRekening, setKodeRekening] = useState('5.1.2.01');
  const [uraian, setUraian] = useState('');
  const [jenis, setJenis] = useState<FinanceEntry['jenis']>('Pengeluaran');
  const [sumberDana, setSumberDana] = useState<FinanceEntry['sumberDana']>('BOS Reguler');
  const [jumlah, setJumlah] = useState(0);
  const [nomorBukti, setNomorBukti] = useState('');

  const summary = useMemo(() => calculateFinanceSummary(finance), [finance]);

  const liveFormEvaluation = useMemo(() => {
    if (!showForm || (sumberDana !== 'BOS Reguler' && sumberDana !== 'BOS Kinerja')) {
      return null;
    }
    return evaluateBosExpense({
      uraian,
      kodeRekening,
      sumberDana,
      jenis,
      jumlah,
    });
  }, [showForm, uraian, kodeRekening, sumberDana, jenis, jumlah]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    await onAddFinance({
      tanggal,
      kodeRekening,
      uraian,
      jenis,
      sumberDana,
      jumlah,
      penanggungJawab: school.kepalaSekolah,
      nomorBukti:
        nomorBukti.trim() ||
        generateDocumentReferenceCode(`BKU-${deriveSchoolShortCode(school)}`),
    });
    setUraian('');
    setJumlah(0);
    setNomorBukti('');
    setShowForm(false);
  };

  const handleCopyDraftToForm = (draft: {
    uraian: string;
    kodeRekening: string;
    jumlah: number;
  }) => {
    setSubTab('ledger');
    setJenis('Pengeluaran');
    setSumberDana('BOS Reguler');
    setUraian(draft.uraian);
    setKodeRekening(draft.kodeRekening);
    setJumlah(draft.jumlah);
    setShowForm(true);
  };

  const handleExportExcel = () => {
    exportToExcel(
      'Laporan_Keuangan_BOS',
      'Laporan_Keuangan_Sekolah.xlsx',
      finance.map((f, idx) => ({
        No: idx + 1,
        Tanggal: f.tanggal,
        Kode_Rekening: f.kodeRekening,
        Nomor_Bukti: f.nomorBukti,
        Jenis: f.jenis,
        Sumber_Dana: f.sumberDana,
        Uraian: f.uraian,
        Nominal_IDR: f.jumlah,
        Status: f.status,
      }))
    );
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation between BKU Ledger & BOS Compliance Checker */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-2 no-print">
        <div className="flex flex-wrap items-center gap-1.5">
          {canInspectLedger && (
            <button
              type="button"
              onClick={() => setSubTab('ledger')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                subTab === 'ledger'
                  ? 'bg-blue-900 text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Wallet className="w-4 h-4" />
              Buku Kas &amp; Transaksi
            </button>
          )}
          <button
            type="button"
            onClick={() => setSubTab('compliance')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              subTab === 'compliance'
                ? 'bg-blue-900 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <BookOpenCheck className="w-4 h-4" />
            Cek Aturan &amp; Anggaran BOS
          </button>
        </div>

        {!isAdmin && (
          <div className="text-[11px] text-slate-600 px-3">
            Semua guru &amp; pegawai dapat mencatat transaksi; penghapusan wajib persetujuan Admin / Kepala Sekolah.
          </div>
        )}
      </div>

      {subTab === 'compliance' || !canInspectLedger ? (
        <BosCompliancePanel
          finance={finance}
          canInspectLedger={canInspectLedger}
          canEditTransactions={canEdit}
          onCopyToTransactionForm={canEdit ? handleCopyDraftToForm : undefined}
        />
      ) : (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 print-grid-3 print-avoid-break">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Total Penerimaan</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-green-700 mt-1">
                {formatRupiah(summary.totalPenerimaan)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Total Pengeluaran</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">
                {formatRupiah(summary.totalPengeluaran)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Saldo Kas Sekolah</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                {formatRupiah(summary.saldoAkhir)}
              </div>
            </div>
          </div>

          {/* Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 no-print">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Buku Kas Umum &amp; Laporan Keuangan Sekolah
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Pelaporan dana BOS Reguler, APBD, dan Komite Sekolah siap ekspor ke Excel dan PDF ({paperSize}).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="w-32">
                <ModalSelect
                  ariaLabel="Pilih ukuran kertas PDF keuangan"
                  modalTitle="Pilih Ukuran Kertas PDF"
                  value={paperSize}
                  triggerSize="sm"
                  onChange={(val) => setPaperSize(val as PaperSize)}
                  options={[
                    { value: 'A4', label: 'Kertas A4', description: '210 × 297 mm' },
                    { value: 'F4', label: 'Kertas F4', description: '215 × 330 mm' },
                  ]}
                />
              </div>
              <button
                type="button"
                onClick={() => exportFinanceReportToPDF(finance, school, paperSize)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Printer className="w-4 h-4 text-red-700" />
                PDF ({paperSize})
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-green-700" />
                Ekspor Excel
              </button>
              {canEdit && onImportFinance && (
                <ExcelImportButton
                  entityLabel="Keuangan BOS / Komite"
                  upsertHint="Transaksi dengan Nomor Bukti sama akan diperbarui; nomor baru akan ditambahkan."
                  parseRows={parseFinanceExcelRows}
                  getPreviewText={(r) =>
                    `${r.tanggal} · ${r.nomorBukti} · ${r.uraian} (${formatRupiah(r.jumlah)})`
                  }
                  onConfirmImport={onImportFinance}
                />
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setShowForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-900 text-white text-xs font-medium rounded-lg hover:bg-blue-800 cursor-pointer"
                >
                  <PlusCircle className="w-4 h-4" />
                  {showForm ? 'Tutup Formulir' : 'Catat Transaksi'}
                </button>
              )}
            </div>
          </div>

          {showForm && canEdit && (
            <form
              onSubmit={handleAdd}
              className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 md:grid-cols-4 gap-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal</label>
                <input
                  type="date"
                  required
                  value={tanggal}
                  onChange={(e) => setTanggal(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Jenis Transaksi
                </label>
                <ModalSelect
                  modalTitle="Pilih Jenis Transaksi"
                  value={jenis}
                  onChange={(val) => setJenis(val as FinanceEntry['jenis'])}
                  options={[
                    { value: 'Penerimaan', label: 'Penerimaan', description: 'Dana masuk ke kas sekolah.' },
                    { value: 'Pengeluaran', label: 'Pengeluaran', description: 'Belanja operasional atau kegiatan.' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Sumber Dana</label>
                <ModalSelect
                  modalTitle="Pilih Sumber Dana"
                  value={sumberDana}
                  onChange={(val) => setSumberDana(val as FinanceEntry['sumberDana'])}
                  options={[
                    { value: 'BOS Reguler', label: 'BOS Reguler' },
                    { value: 'BOS Kinerja', label: 'BOS Kinerja' },
                    { value: 'APBD', label: 'APBD' },
                    { value: 'Komite Sekolah', label: 'Komite Sekolah' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kode Rekening
                </label>
                <input
                  type="text"
                  value={kodeRekening}
                  onChange={(e) => setKodeRekening(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Uraian Transaksi
                </label>
                <input
                  type="text"
                  required
                  value={uraian}
                  onChange={(e) => setUraian(e.target.value)}
                  placeholder="Contoh: Pembelian alat tulis kantor ujian semester"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nominal (Rp)
                </label>
                <input
                  type="number"
                  min={1000}
                  required
                  value={jumlah}
                  onChange={(e) => setJumlah(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nomor Bukti</label>
                <input
                  type="text"
                  value={nomorBukti}
                  onChange={(e) => setNomorBukti(e.target.value)}
                  placeholder="BKK-BOS/2026/..."
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>

              {/* Live BOS compliance hint inside transaction form */}
              {liveFormEvaluation && uraian.trim().length >= 3 && (
                <div
                  data-testid="live-bos-form-check"
                  className={`md:col-span-4 rounded-lg border p-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    liveFormEvaluation.status === 'DILARANG'
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : liveFormEvaluation.status === 'BOLEH'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {liveFormEvaluation.status === 'DILARANG' ? (
                      <XCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                    ) : liveFormEvaluation.status === 'BOLEH' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-bold">
                        Cek Kepatuhan BOS: {liveFormEvaluation.judulSingkat} (
                        {liveFormEvaluation.komponenTerkait})
                      </div>
                      <div className="mt-0.5 opacity-90">{liveFormEvaluation.alasanHukum}</div>
                    </div>
                  </div>
                  {liveFormEvaluation.kodeRekeningSaran !== '-' &&
                    liveFormEvaluation.kodeRekeningSaran !== kodeRekening && (
                      <button
                        type="button"
                        onClick={() => setKodeRekening(liveFormEvaluation.kodeRekeningSaran)}
                        className="px-2.5 py-1.5 bg-white border border-slate-300 rounded text-[11px] font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer shrink-0"
                      >
                        Pakai Rek. {liveFormEvaluation.kodeRekeningSaran}
                      </button>
                    )}
                </div>
              )}

              <div className="md:col-span-4 flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-900 text-white text-sm font-medium rounded-lg hover:bg-blue-800 cursor-pointer"
                >
                  Simpan Transaksi Kas
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {/* Smartphone Card List */}
            <div className="md:hidden divide-y divide-slate-100 print-mobile-only">
              {finance.length === 0 ? (
                <div className="py-8 px-4 text-center text-sm text-slate-500">
                  Belum ada transaksi keuangan.
                </div>
              ) : (
                finance.map((row) => {
                  const isBosExpense =
                    row.jenis === 'Pengeluaran' &&
                    (row.sumberDana === 'BOS Reguler' || row.sumberDana === 'BOS Kinerja');
                  const bosEval = isBosExpense
                    ? evaluateBosExpense({
                        uraian: row.uraian,
                        kodeRekening: row.kodeRekening,
                        sumberDana: row.sumberDana,
                        jenis: row.jenis,
                        jumlah: row.jumlah,
                      })
                    : null;
                  return (
                    <div key={row.id} className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-sm text-slate-900">{row.uraian}</div>
                          <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                            {row.tanggal} · {row.nomorBukti}
                          </div>
                        </div>
                        {onDeleteFinance && (
                          <button
                            type="button"
                            aria-label={`Hapus transaksi ${row.nomorBukti}`}
                            onClick={() => setPendingDelete(row)}
                            className="p-2 -mr-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-xs bg-slate-50 rounded-lg px-3 py-2 border border-slate-100">
                        <div className="min-w-0">
                          <span className="font-mono text-slate-700">{row.kodeRekening}</span>
                          <span className="text-slate-500"> · {row.sumberDana} · {row.status}</span>
                        </div>
                        <span
                          className={`font-mono tabular-nums font-semibold shrink-0 ${
                            row.jenis === 'Penerimaan' ? 'text-green-700' : 'text-red-700'
                          }`}
                        >
                          {row.jenis === 'Penerimaan' ? '+' : '-'} {formatRupiah(row.jumlah)}
                        </span>
                      </div>
                      {bosEval && (
                        <div className="text-[11px] font-medium">
                          {bosEval.status === 'BOLEH' && (
                            <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                              Sesuai BOSP · {bosEval.komponenTerkait}
                            </span>
                          )}
                          {bosEval.status === 'PERLU_CEK' && (
                            <span className="text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                              Perlu Cek Syarat · {bosEval.komponenTerkait}
                            </span>
                          )}
                          {bosEval.status === 'DILARANG' && (
                            <span className="text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded">
                              Peringatan BOS: {bosEval.judulSingkat}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop & Tablet Table */}
            <div className="hidden md:block overflow-x-auto print-desktop-only">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Tanggal · Bukti</th>
                    <th className="py-3 px-4">Kode · Sumber</th>
                    <th className="py-3 px-4">Uraian &amp; Kepatuhan BOS</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Nominal</th>
                    {onDeleteFinance && <th className="py-3 px-4 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {finance.map((row) => {
                    const isBosExpense =
                      row.jenis === 'Pengeluaran' &&
                      (row.sumberDana === 'BOS Reguler' || row.sumberDana === 'BOS Kinerja');
                    const bosEval = isBosExpense
                      ? evaluateBosExpense({
                          uraian: row.uraian,
                          kodeRekening: row.kodeRekening,
                          sumberDana: row.sumberDana,
                          jenis: row.jenis,
                          jumlah: row.jumlah,
                        })
                      : null;

                    return (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs text-slate-800">{row.tanggal}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {row.nomorBukti}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-xs text-slate-800">
                            {row.kodeRekening}
                          </div>
                          <div className="text-xs text-slate-500">{row.sumberDana}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-800">{row.uraian}</div>
                          {bosEval && (
                            <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium">
                              {bosEval.status === 'BOLEH' && (
                                <span className="text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                  Sesuai BOSP · {bosEval.komponenTerkait}
                                </span>
                              )}
                              {bosEval.status === 'PERLU_CEK' && (
                                <span className="text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                  Perlu Cek Syarat · {bosEval.komponenTerkait}
                                </span>
                              )}
                              {bosEval.status === 'DILARANG' && (
                                <span className="text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded">
                                  Peringatan BOS: {bosEval.judulSingkat}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-slate-700">
                          {row.status}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                            row.jenis === 'Penerimaan' ? 'text-green-700' : 'text-red-700'
                          }`}
                        >
                          {row.jenis === 'Penerimaan' ? '+' : '-'} {formatRupiah(row.jumlah)}
                        </td>
                        {onDeleteFinance && (
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              aria-label={`Hapus transaksi ${row.nomorBukti}`}
                              onClick={() => setPendingDelete(row)}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title={isAdmin ? 'Hapus Transaksi Keuangan?' : 'Ajukan Penghapusan Transaksi?'}
        message={
          pendingDelete
            ? isAdmin
              ? `Transaksi ${pendingDelete.nomorBukti} (${pendingDelete.uraian}) sebesar ${formatRupiah(pendingDelete.jumlah)} akan dihapus dari Buku Kas.`
              : `Usulan penghapusan transaksi ${pendingDelete.nomorBukti} (${pendingDelete.uraian}) akan dikirim ke Admin / Kepala Sekolah untuk persetujuan.`
            : ''
        }
        confirmLabel={isAdmin ? 'Hapus Transaksi' : 'Ajukan Penghapusan'}
        busy={deleting}
        onConfirm={async () => {
          if (!pendingDelete || !onDeleteFinance) return;
          setDeleting(true);
          try {
            await onDeleteFinance(pendingDelete.id);
            setPendingDelete(null);
          } finally {
            setDeleting(false);
          }
        }}
      />
    </div>
  );
};
