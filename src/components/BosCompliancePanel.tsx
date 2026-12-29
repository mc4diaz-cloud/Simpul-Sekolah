import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Search,
  BookOpen,
  ShieldAlert,
  Calculator,
  ArrowRight,
  Info,
} from 'lucide-react';
import type { FinanceEntry } from '../types/school';
import { formatRupiah } from '../utils/schoolLogic';
import {
  BOS_ALLOWED_COMPONENTS,
  BOS_PROHIBITIONS,
  analyzeBosBudgetAllocation,
  evaluateBosExpense,
  type BosComplianceStatus,
} from '../utils/bosCompliance';

interface BosCompliancePanelProps {
  finance: FinanceEntry[];
  canInspectLedger: boolean;
  canEditTransactions: boolean;
  onCopyToTransactionForm?: (draft: {
    uraian: string;
    kodeRekening: string;
    jumlah: number;
  }) => void;
}

const QUICK_TESTS = [
  'Pembelian buku teks Kurikulum Merdeka & pojok baca',
  'Honorarium guru GTT Non-ASN terdaftar Dapodik',
  'Honor tambahan guru ASN (PNS / PPPK)',
  'Rehab berat atap kelas roboh dan bangun gedung baru',
  'Tagihan listrik PLN, air PDAM, dan internet sekolah',
  'Pengecatan ruang kelas dan ganti kaca rusak ringan',
  'Pembelian software pelaporan BOS komersial berbayar',
];

function statusStyle(status: BosComplianceStatus) {
  if (status === 'BOLEH') {
    return {
      wrapper: 'border-emerald-200 bg-emerald-50/70',
      badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
      title: 'text-emerald-950',
      label: 'BOLEH DIBIAYAI BOS',
      Icon: CheckCircle2,
      iconColor: 'text-emerald-700',
    };
  }
  if (status === 'DILARANG') {
    return {
      wrapper: 'border-red-200 bg-red-50/80',
      badge: 'bg-red-100 text-red-800 border-red-200',
      title: 'text-red-950',
      label: 'DILARANG DANA BOS',
      Icon: XCircle,
      iconColor: 'text-red-700',
    };
  }
  return {
    wrapper: 'border-amber-200 bg-amber-50/80',
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    title: 'text-amber-950',
    label: 'PERLU CEK SYARAT / PAGU',
    Icon: AlertTriangle,
    iconColor: 'text-amber-700',
  };
}

export const BosCompliancePanel: React.FC<BosCompliancePanelProps> = ({
  finance,
  canInspectLedger,
  canEditTransactions,
  onCopyToTransactionForm,
}) => {
  const [testUraian, setTestUraian] = useState(
    'Pembelian buku teks Kurikulum Merdeka & pojok baca'
  );
  const [testNominal, setTestNominal] = useState<number>(12_000_000);
  const [paguTahunan, setPaguTahunan] = useState<number>(150_000_000);
  const [ruleFilter, setRuleFilter] = useState<'semua' | 'boleh' | 'dilarang'>('semua');
  const [ruleSearch, setRuleSearch] = useState('');

  const evaluation = useMemo(
    () =>
      evaluateBosExpense({
        uraian: testUraian,
        jumlah: testNominal,
        totalPaguTahunan: paguTahunan,
        jenis: 'Pengeluaran',
        sumberDana: 'BOS Reguler',
      }),
    [testUraian, testNominal, paguTahunan]
  );

  const allocation = useMemo(
    () => analyzeBosBudgetAllocation(canInspectLedger ? finance : [], paguTahunan),
    [canInspectLedger, finance, paguTahunan]
  );

  const style = statusStyle(evaluation.status);
  const StatusIcon = style.Icon;

  const filteredAllowed = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    if (!q) return BOS_ALLOWED_COMPONENTS;
    return BOS_ALLOWED_COMPONENTS.filter(
      (c) =>
        c.judul.toLowerCase().includes(q) ||
        c.ringkasan.toLowerCase().includes(q) ||
        c.contohBelanja.some((ex) => ex.toLowerCase().includes(q)) ||
        c.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [ruleSearch]);

  const filteredProhibitions = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    if (!q) return BOS_PROHIBITIONS;
    return BOS_PROHIBITIONS.filter(
      (p) =>
        p.judul.toLowerCase().includes(q) ||
        p.penjelasan.toLowerCase().includes(q) ||
        p.alternatifSolusi.toLowerCase().includes(q)
    );
  }, [ruleSearch]);

  const minBukuNominal = Math.round(paguTahunan * 0.1);
  const maxSarprasNominal = Math.round(paguTahunan * 0.2);
  const maxHonorNominal = Math.round(paguTahunan * 0.2);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-blue-900">
            Asisten Kepatuhan BOSP · Permendikdasmen No. 8 Tahun 2025 &amp; Permendikbudristek 63/2023
          </div>
          <h2 className="text-lg font-bold text-slate-900 mt-0.5">
            Cek Aturan Belanja &amp; Penyusunan Anggaran BOS Sekolah
          </h2>
          <p className="text-xs text-slate-600 mt-1 max-w-3xl">
            Uji rencana belanja sebelum diinput ke RKAS/ARKAS agar tidak melanggar Pasal 60 larangan BOSP,
            sekaligus memantau batas pagu buku (min. 10%), pemeliharaan ringan (maks. 20%), dan honor Non-ASN (maks. 20%).
          </p>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 shrink-0">
          <label
            htmlFor="pagu-bos-input"
            className="block text-[11px] font-medium text-slate-600 mb-1"
          >
            Simulasi Pagu BOS Reguler / Tahun (Rp)
          </label>
          <input
            id="pagu-bos-input"
            type="number"
            min={0}
            step={1_000_000}
            value={paguTahunan}
            onChange={(e) => setPaguTahunan(Math.max(0, Number(e.target.value)))}
            className="w-48 px-2.5 py-1.5 text-sm font-mono font-semibold text-slate-900 bg-white border border-slate-300 rounded-md"
          />
        </div>
      </div>

      {/* Section 1: Interactive Compliance Checker */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Search className="w-4 h-4 text-blue-900" />
          <h3 className="text-sm font-bold text-slate-900">
            1. Cek Kelayakan Item Belanja BOS (Otomatis)
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label
              htmlFor="cek-uraian-bos"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Ketik Uraian Rencana Belanja / Kegiatan
            </label>
            <input
              id="cek-uraian-bos"
              type="text"
              value={testUraian}
              onChange={(e) => setTestUraian(e.target.value)}
              placeholder="Contoh: Beli proyektor kelas, honor guru PNS, cat dinding, buku perpustakaan..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
            />
          </div>
          <div>
            <label
              htmlFor="cek-nominal-bos"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Perkiraan Nominal (Rp)
            </label>
            <input
              id="cek-nominal-bos"
              type="number"
              min={0}
              value={testNominal}
              onChange={(e) => setTestNominal(Math.max(0, Number(e.target.value)))}
              className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        {/* Quick examples */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-slate-500">Contoh Uji Cepat:</div>
          <div className="flex flex-wrap gap-2">
            {QUICK_TESTS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setTestUraian(sample)}
                className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer ${
                  testUraian === sample
                    ? 'bg-blue-900 text-white border-blue-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {sample}
              </button>
            ))}
          </div>
        </div>

        {/* Evaluation Result Box */}
        <div
          data-testid="bos-evaluation-result"
          className={`border rounded-xl p-4 sm:p-5 space-y-3 ${style.wrapper}`}
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <StatusIcon className={`w-5 h-5 mt-0.5 shrink-0 ${style.iconColor}`} />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded border ${style.badge}`}
                  >
                    {style.label}
                  </span>
                  <span className="text-xs font-medium text-slate-600">
                    {evaluation.komponenTerkait}
                  </span>
                </div>
                <h4 className={`text-base font-bold mt-1 ${style.title}`}>
                  {evaluation.judulSingkat}
                </h4>
              </div>
            </div>

            {canEditTransactions &&
              onCopyToTransactionForm &&
              evaluation.status !== 'DILARANG' &&
              testUraian.trim().length >= 3 && (
                <button
                  type="button"
                  onClick={() =>
                    onCopyToTransactionForm({
                      uraian: testUraian.trim(),
                      kodeRekening:
                        evaluation.kodeRekeningSaran !== '-'
                          ? evaluation.kodeRekeningSaran
                          : '5.1.2.01',
                      jumlah: testNominal,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-900 text-white text-xs font-medium rounded-lg hover:bg-blue-800 cursor-pointer shrink-0"
                >
                  Salin ke Formulir Transaksi
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="bg-white/80 border border-slate-200/80 rounded-lg p-3">
              <div className="font-semibold text-slate-800 mb-1">Penjelasan Juknis BOSP</div>
              <p className="text-slate-700 leading-relaxed">{evaluation.alasanHukum}</p>
            </div>
            <div className="bg-white/80 border border-slate-200/80 rounded-lg p-3 space-y-1.5">
              <div className="font-semibold text-slate-800">Rekomendasi Pencatatan / Solusi</div>
              <p className="text-slate-700 leading-relaxed">{evaluation.rekomendasi}</p>
              <div className="pt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                <span>
                  Kode Rekening Saran:{' '}
                  <strong className="font-mono text-slate-900">{evaluation.kodeRekeningSaran}</strong>
                </span>
                {evaluation.batasPorsi && (
                  <span>
                    Batas Porsi: <strong className="text-slate-900">{evaluation.batasPorsi}</strong>
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: RKAS Budget Caps & Realization Monitor */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-blue-900" />
            <h3 className="text-sm font-bold text-slate-900">
              2. Batas Persentase Wajib RKAS (Dari Pagu {formatRupiah(paguTahunan)})
            </h3>
          </div>
          {canInspectLedger && allocation.flaggedProhibitedCount > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-md">
              <ShieldAlert className="w-3.5 h-3.5" />
              {allocation.flaggedProhibitedCount} transaksi BOS terindikasi melanggar aturan
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 print-grid-3 print-avoid-break">
          {/* Card 1: Min 10% Buku */}
          <div className="border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Pengembangan Perpustakaan / Buku
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-900">
                Minimal 10%
              </span>
            </div>
            <div className="text-sm font-mono font-bold text-slate-900">
              Target Min: {formatRupiah(minBukuNominal)}
            </div>
            {canInspectLedger ? (
              <div className="text-xs text-slate-600">
                Tercatat di BKU:{' '}
                <strong className="font-mono text-slate-900">
                  {formatRupiah(allocation.bukuNominal)} ({allocation.bukuPersen}%)
                </strong>
                {!allocation.bukuMemenuhiMinimal10 && (
                  <div className="text-amber-700 mt-1 font-medium">
                    Belum mencapai target minimal 10% pagu tahunan.
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Pastikan rencana anggaran buku teks/nonteks &amp; pojok baca minimal {formatRupiah(minBukuNominal)}.
              </p>
            )}
          </div>

          {/* Card 2: Max 20% Pemeliharaan */}
          <div className="border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Pemeliharaan Sarpras (Rusak Ringan)
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800">
                Maksimal 20%
              </span>
            </div>
            <div className="text-sm font-mono font-bold text-slate-900">
              Batas Maks: {formatRupiah(maxSarprasNominal)}
            </div>
            {canInspectLedger ? (
              <div className="text-xs text-slate-600">
                Tercatat di BKU:{' '}
                <strong className="font-mono text-slate-900">
                  {formatRupiah(allocation.pemeliharaanNominal)} ({allocation.pemeliharaanPersen}%)
                </strong>
                {allocation.pemeliharaanMelebihi20 && (
                  <div className="text-red-700 mt-1 font-medium">
                    Peringatan: Realisasi melebihi pagu maksimal 20%!
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Hanya untuk kerusakan ringan &amp; mebelair, total maksimal {formatRupiah(maxSarprasNominal)}.
              </p>
            )}
          </div>

          {/* Card 3: Max 20% Honor Non-ASN */}
          <div className="border border-slate-200 rounded-lg p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                Honorarium Non-ASN (Sekolah Negeri)
              </span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800">
                Maksimal 20%
              </span>
            </div>
            <div className="text-sm font-mono font-bold text-slate-900">
              Batas Maks: {formatRupiah(maxHonorNominal)}
            </div>
            {canInspectLedger ? (
              <div className="text-xs text-slate-600">
                Tercatat di BKU:{' '}
                <strong className="font-mono text-slate-900">
                  {formatRupiah(allocation.honorNominal)} ({allocation.honorPersen}%)
                </strong>
                {allocation.honorMelebihi20 && (
                  <div className="text-red-700 mt-1 font-medium">
                    Peringatan: Belanja honor melebihi batas 20% sekolah negeri!
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-500">
                Khusus Non-ASN terdata Dapodik &amp; non-TPG, batas {formatRupiah(maxHonorNominal)}.
              </p>
            )}
          </div>
        </div>

        <div className="flex items-start gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
          <Info className="w-4 h-4 text-blue-900 shrink-0 mt-0.5" />
          <span>
            <strong>Catatan Tata Kelola Bendahara BOS:</strong> Guru berstatus ASN tidak diperbolehkan
            merangkap sebagai Bendahara BOS apabila terdapat Tenaga Kependidikan (Tata Usaha). Penunjukan
            Bendahara BOS ditetapkan melalui SK Kepala Sekolah.
          </span>
        </div>
      </div>

      {/* Section 3: Complete Searchable Reference Guide */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-blue-900" />
            <h3 className="text-sm font-bold text-slate-900">
              3. Daftar Lengkap Penggunaan yang Diperbolehkan &amp; Dilarang
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={ruleSearch}
              onChange={(e) => setRuleSearch(e.target.value)}
              placeholder="Cari aturan (mis: buku, honor, gedung, internet)..."
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg w-full sm:w-64"
            />
            <div className="inline-flex border border-slate-200 rounded-lg overflow-hidden text-xs">
              {(
                [
                  { id: 'semua', label: 'Semua' },
                  { id: 'boleh', label: `Boleh (${BOS_ALLOWED_COMPONENTS.length})` },
                  { id: 'dilarang', label: `Dilarang (${BOS_PROHIBITIONS.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRuleFilter(tab.id)}
                  className={`px-3 py-1.5 font-medium cursor-pointer ${
                    ruleFilter === tab.id
                      ? 'bg-blue-900 text-white'
                      : 'bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {(ruleFilter === 'semua' || ruleFilter === 'boleh') && (
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wide text-emerald-800">
              A. 12 Komponen Penggunaan Dana BOS Reguler yang Diperbolehkan
            </h4>
            {filteredAllowed.length === 0 ? (
              <div className="text-xs text-slate-500 py-3">
                Tidak ada komponen yang cocok dengan kata kunci pencarian.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredAllowed.map((comp) => (
                  <div
                    key={comp.id}
                    className="border border-slate-200 rounded-lg p-4 space-y-2 hover:border-emerald-300 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-bold text-slate-900">
                        {comp.nomor}. {comp.judul}
                      </div>
                      <span className="font-mono text-[11px] bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded shrink-0">
                        Rek. {comp.kodeRekeningHint}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{comp.ringkasan}</p>
                    <ul className="text-[11px] text-slate-700 list-disc pl-4 space-y-0.5">
                      {comp.contohBelanja.map((ex) => (
                        <li key={ex}>{ex}</li>
                      ))}
                    </ul>
                    {comp.aturanPorsi && (
                      <div className="text-[11px] font-semibold text-blue-900 bg-blue-50 border border-blue-100 rounded px-2.5 py-1">
                        Aturan Porsi: {comp.aturanPorsi}
                      </div>
                    )}
                    {comp.jenjangKhusus && (
                      <div className="text-[11px] font-medium text-slate-600">
                        Jenjang: {comp.jenjangKhusus}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-500 italic">
                      Catatan: {comp.catatanPenting}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {(ruleFilter === 'semua' || ruleFilter === 'dilarang') && (
          <div className="space-y-3 pt-2">
            <h4 className="text-xs font-bold uppercase tracking-wide text-red-800">
              B. Larangan Penggunaan Dana BOSP (Pasal 60 &amp; Ketentuan Juknis)
            </h4>
            {filteredProhibitions.length === 0 ? (
              <div className="text-xs text-slate-500 py-3">
                Tidak ada aturan larangan yang cocok dengan kata kunci pencarian.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredProhibitions.map((rule) => (
                  <div
                    key={rule.id}
                    className="border border-red-200 bg-red-50/40 rounded-lg p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-bold text-red-950">{rule.judul}</div>
                      <span className="text-[10px] font-semibold bg-red-100 text-red-800 px-1.5 py-0.5 rounded shrink-0">
                        {rule.kode}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">{rule.penjelasan}</p>
                    <div className="text-[11px] text-slate-700 bg-white border border-red-100 rounded px-2.5 py-1.5">
                      <strong className="text-slate-900">Solusi Sah:</strong> {rule.alternatifSolusi}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
