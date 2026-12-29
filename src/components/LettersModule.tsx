import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  FileText,
  ScanBarcode,
  FileCheck2,
  Printer,
  Download,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  FileSpreadsheet,
  Plus,
  Camera,
  Trash2,
  Info,
  Pencil,
  RotateCcw,
} from 'lucide-react';
import { ModalSelect } from './ui/ModalSelect';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { ModalDialog } from './ui/ModalDialog';
import type {
  OfficialLetter,
  SchoolProfile,
  Student,
  StaffMember,
  UserRole,
  KopStyle,
  PaperSize,
  LetterDirection,
  LetterFormatCategory,
} from '../types/school';
import {
  computeNextLetterSequenceInfo,
  deriveSchoolShortCode,
  extractSequenceFromLetterNumber,
  generateDocumentReferenceCode,
  generateOfficialLetterNumber,
} from '../utils/schoolLogic';
import { signOfficialDocumentECDSA, verifyOfficialDocumentECDSA } from '../utils/cryptoEngine';
import { exportLetterToPDF, exportLetterToWord, exportToExcel } from '../utils/exportEngine';
import { buildSchoolKopData, isSafeEmblemUrl } from '../utils/aksaraBali';
import {
  LETTER_TEMPLATES,
  buildLetterTemplateDraft,
  type LetterTemplateId,
} from '../utils/letterTemplates';

interface LettersModuleProps {
  letters: OfficialLetter[];
  school: SchoolProfile;
  students?: Student[];
  staff?: StaffMember[];
  role: UserRole;
  userEmail: string;
  userName: string;
  onCreateLetter: (
    letter: Omit<OfficialLetter, 'id' | 'createdAt' | 'updatedAt' | 'createdBy' | 'status'>
  ) => Promise<void>;
  onApproveLetter: (id: string, status: 'Disetujui' | 'Ditolak', note?: string) => Promise<void>;
  onSignLetter: (id: string, signature: NonNullable<OfficialLetter['digitalSignature']>) => Promise<void>;
  onDeleteLetter?: (id: string) => Promise<void>;
  onUpdateSchool?: (updated: SchoolProfile) => Promise<void>;
}

function formatTanggalSuratId(raw?: string): string {
  if (!raw || !raw.trim()) return '-';
  const parsed = new Date(`${raw.trim()}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

const KLASIFIKASI_OPTIONS = [
  { code: '421.2', label: '421.2 — Pendidikan Dasar / Siswa' },
  { code: '421.3', label: '421.3 — Pendidikan Menengah' },
  { code: '005', label: '005 — Undangan Resmi' },
  { code: '800', label: '800 — Kepegawaian' },
  { code: '900', label: '900 — Keuangan / BOS' },
  { code: '420', label: '420 — Pendidikan Umum' },
];

export const LettersModule: React.FC<LettersModuleProps> = ({
  letters,
  school,
  students = [],
  staff = [],
  role,
  userName,
  onCreateLetter,
  onApproveLetter,
  onSignLetter,
  onDeleteLetter,
  onUpdateSchool,
}) => {
  const [filterArah, setFilterArah] = useState<'semua' | LetterDirection>('semua');
  const [selectedId, setSelectedId] = useState<string>(letters[0]?.id || '');
  const [showComposer, setShowComposer] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<OfficialLetter | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Barcode scanner state
  const [barcodeInput, setBarcodeInput] = useState('');
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const manualNumberInputRef = useRef<HTMLInputElement | null>(null);

  // Sequence detail modal state
  const [seqDetailOpen, setSeqDetailOpen] = useState(false);
  const [draftLastLetterNumber, setDraftLastLetterNumber] = useState(
    school.nomorSuratTerakhir || ''
  );
  const [draftLastUrut, setDraftLastUrut] = useState<number>(school.nomorUrutSuratTerakhir ?? 0);
  const [savingSeq, setSavingSeq] = useState(false);

  // Composer state
  const [templateId, setTemplateId] = useState<LetterTemplateId>('surat_kustom');
  const [kategoriFormat, setKategoriFormat] = useState<LetterFormatCategory>('surat_dinas');
  const [judulDokumen, setJudulDokumen] = useState<string>('');
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [selectedStaffId, setSelectedStaffId] = useState<string>('');
  const [arah, setArah] = useState<LetterDirection>('keluar');
  const [klasifikasiKode, setKlasifikasiKode] = useState('421.2');
  const [tanggalSurat, setTanggalSurat] = useState(() => new Date().toISOString().slice(0, 10));
  const [nomorManual, setNomorManual] = useState(false);
  const [manualNumberText, setManualNumberText] = useState('');
  const [kopStyle, setKopStyle] = useState<KopStyle>('aksara_bali');
  const [ukuranKertas, setUkuranKertas] = useState<PaperSize>('F4');
  const [sifat, setSifat] = useState<OfficialLetter['sifat']>('Penting');
  const [lampiran, setLampiran] = useState('-');
  const [perihal, setPerihal] = useState('');
  const [tujuanAtauPengirim, setTujuanAtauPengirim] = useState('');
  const [isiSurat, setIsiSurat] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Signature QR preview & verification
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [verifyBadge, setVerifyBadge] = useState<string | null>(null);

  const sequenceInfo = useMemo(
    () =>
      computeNextLetterSequenceInfo({
        letters,
        lastSchoolSequence: school.nomorUrutSuratTerakhir,
        lastSchoolLetterNumber: school.nomorSuratTerakhir,
      }),
    [letters, school.nomorUrutSuratTerakhir, school.nomorSuratTerakhir]
  );

  const nextNomorUrut = sequenceInfo.nextUrut;

  const autoGeneratedNumber = useMemo(
    () =>
      generateOfficialLetterNumber({
        klasifikasiKode,
        nomorUrut: nextNomorUrut,
        kodeSuratSekolah: school.kodeSuratSekolah,
        tanggalSurat,
      }),
    [klasifikasiKode, nextNomorUrut, school.kodeSuratSekolah, tanggalSurat]
  );

  const effectiveNomorSurat = nomorManual ? manualNumberText : autoGeneratedNumber;
  const parsedManualSeq = useMemo(
    () => (nomorManual ? extractSequenceFromLetterNumber(manualNumberText) : null),
    [nomorManual, manualNumberText]
  );

  const openSequenceDetailModal = () => {
    setDraftLastLetterNumber(school.nomorSuratTerakhir || '');
    setDraftLastUrut(school.nomorUrutSuratTerakhir ?? 0);
    setSeqDetailOpen(true);
  };

  const handleSaveSchoolLastSequence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateSchool) return;
    setSavingSeq(true);
    try {
      await onUpdateSchool({
        ...school,
        nomorSuratTerakhir: draftLastLetterNumber.trim(),
        nomorUrutSuratTerakhir: Math.max(0, Math.min(999999, Math.floor(draftLastUrut || 0))),
      });
      setSeqDetailOpen(false);
    } finally {
      setSavingSeq(false);
    }
  };

  const filteredLetters = useMemo(() => {
    if (filterArah === 'semua') return letters;
    return letters.filter((l) => l.arah === filterArah);
  }, [letters, filterArah]);

  const activeLetter = useMemo(
    () => letters.find((l) => l.id === selectedId) || filteredLetters[0] || null,
    [letters, filteredLetters, selectedId]
  );

  useEffect(() => {
    if (!activeLetter?.digitalSignature) {
      setQrDataUrl('');
      setVerifyBadge(null);
      return;
    }
    const verifyText = `TTE:${activeLetter.digitalSignature.certificateId}|NO:${activeLetter.nomorSurat}|HASH:${activeLetter.digitalSignature.documentHash.slice(0, 16)}`;
    QRCode.toDataURL(verifyText, { width: 140, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [activeLetter]);

  const handleBarcodeLookup = (codeRaw?: string) => {
    const code = (codeRaw ?? barcodeInput).trim();
    if (!code) return;
    const found = letters.find(
      (l) => l.barcodeCode.toLowerCase() === code.toLowerCase() || l.nomorSurat.toLowerCase() === code.toLowerCase()
    );
    if (found) {
      setSelectedId(found.id);
      setScanMessage(`Ditemukan arsip surat ${found.arah.toUpperCase()}: ${found.nomorSurat}`);
    } else {
      setShowComposer(true);
      setArah('masuk');
      setNomorManual(true);
      setManualNumberText(code);
      setScanMessage(`Barcode "${code}" belum ada di arsip — formulir Surat Masuk dibuka otomatis.`);
    }
  };

  const stopCameraScanner = () => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    const stream = streamRef.current || (videoRef.current?.srcObject as MediaStream | null);
    stream?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCameraScanner();
    };
  }, []);

  const toggleCameraScanner = async () => {
    if (cameraActive) {
      stopCameraScanner();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanMessage('Kamera tidak tersedia pada perangkat ini. Gunakan input atau pemindai barcode USB.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);

      const BarcodeDetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts?: { formats?: string[] }) => {
            detect: (el: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
          };
        }
      ).BarcodeDetector;

      if (BarcodeDetectorCtor) {
        const detector = new BarcodeDetectorCtor({
          formats: ['code_128', 'code_39', 'qr_code', 'ean_13'],
        });
        scanTimerRef.current = window.setInterval(() => {
          const video = videoRef.current;
          if (!video || video.readyState < 2) return;
          detector
            .detect(video)
            .then((codes) => {
              const value = codes.find((c) => c.rawValue)?.rawValue;
              if (value) {
                setBarcodeInput(value);
                handleBarcodeLookup(value);
                stopCameraScanner();
              }
            })
            .catch(() => {});
        }, 450);
      } else {
        setScanMessage(
          'Browser ini belum mendukung pembaca barcode kamera otomatis. Arahkan barcode lalu gunakan input manual atau scanner USB.'
        );
      }
    } catch {
      setScanMessage('Izin kamera ditolak. Gunakan input barcode manual atau scanner USB.');
    }
  };

  const activeTemplateSpec = useMemo(
    () => LETTER_TEMPLATES.find((t) => t.id === templateId) || LETTER_TEMPLATES[LETTER_TEMPLATES.length - 1],
    [templateId]
  );

  const applyTemplateSelection = (
    nextTemplateId: LetterTemplateId,
    nextStudentId: string = selectedStudentId,
    nextStaffId: string = selectedStaffId
  ) => {
    setTemplateId(nextTemplateId);
    const st = students.find((s) => s.id === nextStudentId);
    const sf = staff.find((g) => g.id === nextStaffId);
    const draft = buildLetterTemplateDraft({
      templateId: nextTemplateId,
      school,
      student: st,
      staff: sf,
      tanggalSurat,
    });
    setArah(draft.arah);
    setKategoriFormat(draft.kategoriFormat);
    setJudulDokumen(draft.judulDokumen || '');
    setKlasifikasiKode(draft.klasifikasiKode);
    setSifat(draft.sifat);
    setLampiran(draft.lampiran);
    if (nextTemplateId !== 'surat_kustom') {
      setPerihal(draft.perihal);
      setTujuanAtauPengirim(draft.tujuanAtauPengirim);
      setIsiSurat(draft.isiSurat);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!perihal.trim() || !effectiveNomorSurat.trim()) return;
    setSubmitting(true);
    try {
      const resolvedNomorUrut = nomorManual
        ? parsedManualSeq ?? (arah === 'masuk' ? 0 : nextNomorUrut)
        : arah === 'masuk'
          ? 0
          : nextNomorUrut;
      await onCreateLetter({
        arah,
        templateId,
        kategoriFormat,
        judulDokumen: judulDokumen.trim() || undefined,
        barcodeCode:
          barcodeInput.trim() ||
          generateDocumentReferenceCode(deriveSchoolShortCode(school)),
        klasifikasiKode,
        nomorUrut: resolvedNomorUrut,
        nomorSurat: effectiveNomorSurat.trim(),
        nomorManual,
        kopStyle,
        tanggalSurat,
        lampiran,
        sifat,
        perihal: perihal.trim(),
        tujuanAtauPengirim: tujuanAtauPengirim.trim() || '-',
        isiSurat: isiSurat.trim(),
        ukuranKertas,
      });
      setPerihal('');
      setTujuanAtauPengirim('');
      setIsiSurat('');
      setBarcodeInput('');
      setNomorManual(false);
      setManualNumberText('');
      setTemplateId('surat_kustom');
      setKategoriFormat('surat_dinas');
      setJudulDokumen('');
      setShowComposer(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignDigital = async (letter: OfficialLetter) => {
    const canonical = `${letter.nomorSurat}|${letter.tanggalSurat}|${letter.perihal}|${letter.isiSurat}`;
    const sig = await signOfficialDocumentECDSA({
      canonicalPayload: canonical,
      signedBy: school.kepalaSekolah || userName,
      signerNip: school.nipKepalaSekolah,
      signerRole: 'Kepala Sekolah',
    });
    await onSignLetter(letter.id, sig);
    setVerifyBadge('Tanda tangan ECDSA P-256 berhasil diterbitkan dan disegel.');
  };

  const handleVerifySignature = async (letter: OfficialLetter) => {
    if (!letter.digitalSignature) return;
    const canonical = `${letter.nomorSurat}|${letter.tanggalSurat}|${letter.perihal}|${letter.isiSurat}`;
    const ok = await verifyOfficialDocumentECDSA(canonical, letter.digitalSignature);
    setVerifyBadge(
      ok
        ? `SAH: Hash SHA-256 & tanda tangan ECDSA cocok (${letter.digitalSignature.certificateId}).`
        : 'PERINGATAN: Dokumen telah berubah setelah ditandatangani!'
    );
  };

  const handleExportArchiveExcel = () => {
    exportToExcel(
      'Arsip_Surat_Dinas',
      'Arsip_Surat_Masuk_Keluar.xlsx',
      letters.map((l, i) => ({
        No: i + 1,
        Arah: l.arah.toUpperCase(),
        Kode_Barcode: l.barcodeCode,
        Nomor_Surat: l.nomorSurat,
        Tanggal: l.tanggalSurat,
        Kop: l.kopStyle === 'aksara_bali' ? 'Kop Aksara Bali' : 'Kop Biasa',
        Perihal: l.perihal,
        Tujuan_Pengirim: l.tujuanAtauPengirim,
        Kertas: l.ukuranKertas,
        Status: l.status,
        Sertifikat_TTE: l.digitalSignature?.certificateId || '-',
      }))
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Action & Barcode Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Surat Menyurat, Kop Aksara Bali & Arsip Digital
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Penomoran otomatis dinas, pemindaian barcode surat masuk/keluar, TTE tersertifikasi, dan ekspor PDF/Word A4 & F4.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportArchiveExcel}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-green-700" />
              Ekspor Arsip Excel
            </button>
            <button
              type="button"
              onClick={() => setShowComposer((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-900 text-white text-xs font-medium rounded-lg hover:bg-blue-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {showComposer ? 'Tutup Editor Surat' : 'Buat / Catat Surat'}
            </button>
          </div>
        </div>

        {/* Barcode / QR Scanner Integration */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-3 border-t border-slate-100">
          <div className="relative flex-1">
            <ScanBarcode className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleBarcodeLookup();
                }
              }}
              placeholder="Pindai barcode / ketik kode surat masuk atau keluar (contoh: SKL-20260001)..."
              className="w-full pl-9 pr-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-900"
            />
          </div>
          <button
            type="button"
            onClick={() => handleBarcodeLookup()}
            className="px-3.5 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            Proses Barcode
          </button>
          <button
            type="button"
            onClick={toggleCameraScanner}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" />
            {cameraActive ? 'Tutup Kamera' : 'Kamera Barcode'}
          </button>
        </div>

        {scanMessage && (
          <p className="text-xs text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
            {scanMessage}
          </p>
        )}

        {cameraActive && (
          <div className="border border-slate-200 rounded-lg p-3 bg-slate-950 text-white flex flex-col items-center gap-2">
            <video ref={videoRef} className="w-full max-w-sm rounded" muted playsInline />
            <p className="text-[11px] text-slate-300">
              Arahkan barcode/QR surat ke kamera atau gunakan pemindai barcode USB pada kolom di atas.
            </p>
          </div>
        )}
      </div>

      {/* Composer Modal/Card */}
      {showComposer && (
        <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 no-print">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">
              Formulir Surat Dinas & Penomoran Pemerintah
            </h3>
            <span className="text-xs text-slate-500">
              Pilih template baku sekolah untuk mengisi redaksi & nomor secara otomatis
            </span>
          </div>

          {/* Template & Dapodik Subject Auto-Fill Bar */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 p-4 rounded-lg bg-slate-50 border border-slate-200">
            <div className={activeTemplateSpec.subjectType === 'none' ? 'md:col-span-12' : 'md:col-span-7'}>
              <label htmlFor="letter-template-select" className="block text-xs font-semibold text-slate-800 mb-1">
                Template Format Surat Resmi Sekolah
              </label>
              <ModalSelect
                id="letter-template-select"
                modalTitle="Pilih Template Format Surat"
                modalSubtitle="Template otomatis mengisi redaksi, klasifikasi, dan format surat resmi."
                value={templateId}
                searchable
                onChange={(val) => applyTemplateSelection(val as LetterTemplateId)}
                options={LETTER_TEMPLATES.map((t) => ({
                  value: t.id,
                  label: t.label,
                  group: t.group,
                }))}
              />
            </div>

            {activeTemplateSpec.subjectType === 'staff' && (
              <div className="md:col-span-5">
                <label htmlFor="letter-staff-picker" className="block text-xs font-semibold text-slate-800 mb-1">
                  Pilih Guru / Pegawai (Auto-Isi Dapodik)
                </label>
                <ModalSelect
                  id="letter-staff-picker"
                  modalTitle="Pilih Guru / Pegawai"
                  modalSubtitle="Data NIP/NIPPPK dan jabatan akan terisi otomatis ke dalam surat."
                  value={selectedStaffId}
                  searchable
                  placeholder="-- Pilih Guru / Pegawai --"
                  onChange={(val) => {
                    setSelectedStaffId(val);
                    applyTemplateSelection(templateId, selectedStudentId, val);
                  }}
                  options={[
                    { value: '', label: '-- Kosongkan Pilihan --' },
                    ...staff.map((g) => ({
                      value: g.id,
                      label: g.nama,
                      description: `${g.jabatan} · ${g.statusKepegawaian}`,
                    })),
                  ]}
                />
              </div>
            )}

            {activeTemplateSpec.subjectType === 'student' && (
              <div className="md:col-span-5">
                <label htmlFor="letter-student-picker" className="block text-xs font-semibold text-slate-800 mb-1">
                  Pilih Siswa (Auto-Isi NISN & Data Dapodik)
                </label>
                <ModalSelect
                  id="letter-student-picker"
                  modalTitle="Pilih Siswa Terdaftar"
                  modalSubtitle="Data NISN, kelas, dan identitas siswa akan terisi otomatis ke surat."
                  value={selectedStudentId}
                  searchable
                  placeholder="-- Pilih Siswa Terdaftar --"
                  onChange={(val) => {
                    setSelectedStudentId(val);
                    applyTemplateSelection(templateId, val, selectedStaffId);
                  }}
                  options={[
                    { value: '', label: '-- Kosongkan Pilihan --' },
                    ...students.map((s) => ({
                      value: s.id,
                      label: s.nama,
                      description: `Kelas ${s.rombel} · NISN ${s.nisn}`,
                    })),
                  ]}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Jenis / Arah Surat</label>
              <ModalSelect
                modalTitle="Pilih Jenis / Arah Surat"
                value={arah}
                onChange={(val) => setArah(val as LetterDirection)}
                options={[
                  {
                    value: 'keluar',
                    label: 'Surat Keluar (Resmi Sekolah)',
                    description: 'Surat yang dibuat dan dikirim oleh sekolah.',
                  },
                  {
                    value: 'masuk',
                    label: 'Surat Masuk (Arsip Eksternal)',
                    description: 'Surat dari dinas atau instansi luar untuk diarsipkan.',
                  },
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Format Kop Surat</label>
              <ModalSelect
                modalTitle="Pilih Format Kop Surat"
                value={kopStyle}
                onChange={(val) => setKopStyle(val as KopStyle)}
                options={[
                  {
                    value: 'aksara_bali',
                    label: 'Kop dengan Aksara Bali (Baku Bali)',
                    description: 'Sesuai Pergub Bali No. 80 Tahun 2018.',
                  },
                  {
                    value: 'biasa',
                    label: 'Kop Standar Nasional (Biasa)',
                    description: 'Kop surat latin resmi standar nasional.',
                  },
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ukuran Kertas Cetak</label>
              <ModalSelect
                modalTitle="Pilih Ukuran Kertas Cetak"
                value={ukuranKertas}
                onChange={(val) => setUkuranKertas(val as PaperSize)}
                options={[
                  { value: 'F4', label: 'F4 / Folio (215 × 330 mm)' },
                  { value: 'A4', label: 'A4 Standar (210 × 297 mm)' },
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Klasifikasi Tata Naskah</label>
              <ModalSelect
                modalTitle="Pilih Klasifikasi Tata Naskah"
                value={klasifikasiKode}
                searchable
                onChange={(val) => setKlasifikasiKode(val)}
                options={KLASIFIKASI_OPTIONS.map((opt) => ({
                  value: opt.code,
                  label: opt.label,
                }))}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Tanggal Surat</label>
              <input
                type="date"
                value={tanggalSurat}
                onChange={(e) => setTanggalSurat(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Sifat & Lampiran</label>
              <div className="grid grid-cols-2 gap-2">
                <ModalSelect
                  modalTitle="Pilih Sifat Surat"
                  value={sifat}
                  onChange={(val) => setSifat(val as OfficialLetter['sifat'])}
                  options={[
                    { value: 'Biasa', label: 'Biasa' },
                    { value: 'Penting', label: 'Penting' },
                    { value: 'Segera', label: 'Segera' },
                    { value: 'Rahasia', label: 'Rahasia' },
                  ]}
                />
                <input
                  type="text"
                  value={lampiran}
                  onChange={(e) => setLampiran(e.target.value)}
                  placeholder="Lampiran"
                  className="px-2.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <div className="relative flex flex-wrap items-center gap-1.5">
                  <label
                    htmlFor="composer-nomor-surat"
                    className="text-xs font-medium text-slate-700"
                  >
                    Nomor Surat Dinas ({nomorManual ? 'Mode Manual' : 'Otomatis Pemerintah'})
                  </label>
                  <div className="sm:relative group/seq inline-flex items-center">
                    <button
                      type="button"
                      onClick={openSequenceDetailModal}
                      title="Klik untuk detail nomor surat terakhir"
                      aria-label="Klik untuk detail nomor surat terakhir"
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 text-[11px] font-medium text-slate-600 hover:text-blue-900 transition-colors cursor-pointer"
                    >
                      <Info className="w-3 h-3 shrink-0" />
                      <span>Detail Acuan</span>
                    </button>
                    {!seqDetailOpen && (
                      <div
                        role="tooltip"
                        className="pointer-events-none hidden group-hover/seq:block group-focus-within/seq:block absolute left-0 sm:left-1/2 sm:-translate-x-1/2 bottom-full mb-1.5 z-20 w-60 max-w-[calc(100vw-3rem)] rounded-lg bg-slate-900 text-white px-2.5 py-2 text-[11px] leading-snug shadow-lg"
                      >
                        <div className="font-semibold text-white">
                          Klik untuk detail nomor surat terakhir
                        </div>
                        <div className="text-slate-300 mt-0.5">
                          {sequenceInfo.effectiveLastUrut > 0
                            ? `Melanjutkan dari urut #${sequenceInfo.effectiveLastUrut} (${
                                sequenceInfo.source === 'archive' ? 'arsip surat' : 'pengaturan sekolah'
                              }).`
                            : 'Belum ada nomor sebelumnya (mulai dari 001).'}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                <label className="flex items-center gap-1.5 text-xs text-blue-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={nomorManual}
                    onChange={(e) => {
                      setNomorManual(e.target.checked);
                      if (e.target.checked && !manualNumberText) {
                        setManualNumberText(autoGeneratedNumber);
                      }
                    }}
                  />
                  Edit Manual
                </label>
              </div>
              <input
                ref={manualNumberInputRef}
                id="composer-nomor-surat"
                type="text"
                required
                readOnly={!nomorManual}
                value={effectiveNomorSurat}
                onChange={(e) => setManualNumberText(e.target.value)}
                className={`w-full px-3 py-2 text-sm font-mono border rounded-lg ${
                  nomorManual ? 'border-blue-900 bg-white' : 'border-slate-200 bg-slate-50 text-slate-800'
                }`}
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {nomorManual ? (
                  parsedManualSeq !== null ? (
                    <>
                      Mode manual aktif — angka urut terdeteksi{' '}
                      <span className="font-mono font-semibold text-slate-700">
                        #{parsedManualSeq}
                      </span>{' '}
                      (surat keluar berikutnya otomatis lanjut ke{' '}
                      <span className="font-mono font-semibold text-blue-900">
                        #{Math.max(sequenceInfo.effectiveLastUrut, arah === 'masuk' ? 0 : parsedManualSeq) + 1}
                      </span>
                      ).
                    </>
                  ) : (
                    'Mode manual aktif — Anda bebas menyesuaikan format nomor surat.'
                  )
                ) : sequenceInfo.effectiveLastUrut > 0 ? (
                  <>
                    Otomatis melanjutkan urut{' '}
                    <span className="font-mono font-semibold text-slate-700">
                      #{sequenceInfo.nextUrut}
                    </span>{' '}
                    dari nomor terakhir{' '}
                    <span className="font-mono text-slate-700">
                      #{sequenceInfo.effectiveLastUrut}
                    </span>{' '}
                    ({sequenceInfo.source === 'archive' ? 'arsip surat' : 'pengaturan sekolah'}).
                  </>
                ) : (
                  'Mulai dari urut 001. Klik "Detail Acuan" jika sekolah sudah punya nomor terakhir sebelumnya.'
                )}
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {arah === 'keluar' ? 'Tujuan Surat (Kepada Yth.)' : 'Instansi Pengirim'}
              </label>
              <input
                required
                type="text"
                value={tujuanAtauPengirim}
                onChange={(e) => setTujuanAtauPengirim(e.target.value)}
                placeholder="Kepala Dinas Pendidikan / Orang Tua Siswa"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Perihal Surat</label>
              <input
                required
                type="text"
                value={perihal}
                onChange={(e) => setPerihal(e.target.value)}
                placeholder="Contoh: Permohonan Verifikasi Data Dapodik Semester Genap"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-slate-700 mb-1">Isi Surat Resmi</label>
              <textarea
                rows={5}
                required
                value={isiSurat}
                onChange={(e) => setIsiSurat(e.target.value)}
                placeholder="Dengan hormat, bersama ini kami sampaikan..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 bg-blue-900 text-white text-sm font-medium rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              {submitting ? 'Menyimpan...' : 'Simpan & Ajukan Persetujuan'}
            </button>
          </div>
        </form>
      )}

      {/* Split Archive List + Document Preview Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start print-letter-layout">
        {/* Left List */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden no-print">
          <div className="p-3 border-b border-slate-200 flex items-center gap-1 bg-slate-50">
            {(['semua', 'keluar', 'masuk'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterArah(tab)}
                className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md capitalize cursor-pointer ${
                  filterArah === tab
                    ? 'bg-white text-slate-900 border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab === 'semua' ? `Semua (${letters.length})` : `Surat ${tab}`}
              </button>
            ))}
          </div>

          <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
            {filteredLetters.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`w-full text-left p-4 transition-colors cursor-pointer ${
                  activeLetter?.id === item.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
                  <span>{item.arah.toUpperCase()} · {item.ukuranKertas}</span>
                  <span
                    className={
                      item.status === 'Ditandatangani' || item.status === 'Disetujui'
                        ? 'text-green-700 font-semibold'
                        : item.status === 'Ditolak'
                        ? 'text-red-700 font-semibold'
                        : 'text-amber-700 font-semibold'
                    }
                  >
                    {item.status}
                  </span>
                </div>
                <div className="text-xs font-mono text-slate-700 mt-1 truncate">{item.nomorSurat}</div>
                <div className="text-sm font-medium text-slate-900 mt-0.5 line-clamp-2">
                  {item.perihal}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Barcode: {item.barcodeCode} · {item.kopStyle === 'aksara_bali' ? 'Aksara Bali' : 'Kop Biasa'}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Right Preview & Actions */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5 print-letter-wrapper">
          {!activeLetter ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Pilih surat di panel kiri untuk melihat pratinjau cetak dan ekspor dokumen.
            </div>
          ) : (
            <>
              {/* Action Controls Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 no-print">
                <div className="flex flex-wrap items-center gap-2">
                  {role === 'admin' && activeLetter.status === 'Menunggu Persetujuan' && (
                    <>
                      <button
                        type="button"
                        onClick={() => onApproveLetter(activeLetter.id, 'Disetujui')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-green-700 text-white text-xs font-medium rounded-lg hover:bg-green-800 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Setujui Surat
                      </button>
                      <button
                        type="button"
                        onClick={() => onApproveLetter(activeLetter.id, 'Ditolak', 'Perlu revisi redaksi')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-200 text-red-700 text-xs font-medium rounded-lg hover:bg-red-50 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Tolak
                      </button>
                    </>
                  )}

                  {role === 'admin' && !activeLetter.digitalSignature && (
                    <button
                      type="button"
                      onClick={() => handleSignDigital(activeLetter)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-900 text-white text-xs font-medium rounded-lg hover:bg-blue-800 cursor-pointer"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Tandatangani Digital (TTE)
                    </button>
                  )}

                  {activeLetter.digitalSignature && (
                    <button
                      type="button"
                      onClick={() => handleVerifySignature(activeLetter)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-blue-200 bg-blue-50 text-blue-900 text-xs font-medium rounded-lg hover:bg-blue-100 cursor-pointer"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      Verifikasi Keaslian TTE
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Cetak ({activeLetter.ukuranKertas})
                  </button>
                  <button
                    type="button"
                    onClick={() => exportLetterToPDF(activeLetter, school, qrDataUrl)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5 text-red-700" />
                    Ekspor PDF ({activeLetter.ukuranKertas})
                  </button>
                  <button
                    type="button"
                    onClick={() => exportLetterToWord(activeLetter, school)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-blue-700" />
                    Ekspor Word ({activeLetter.ukuranKertas})
                  </button>
                  {onDeleteLetter && (
                    <button
                      type="button"
                      onClick={() => setPendingDelete(activeLetter)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-200 text-red-700 text-xs font-medium rounded-lg hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {role === 'admin' ? 'Hapus' : 'Ajukan Hapus'}
                    </button>
                  )}
                </div>
              </div>

              {verifyBadge && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono text-slate-800 no-print">
                  {verifyBadge}
                </div>
              )}

              {/* Paper Print Preview */}
              <div
                className={`border border-slate-300 rounded-lg p-4 sm:p-8 bg-white text-slate-900 space-y-5 print-letter-sheet ${
                  activeLetter.ukuranKertas === 'F4' ? 'print-paper-f4' : ''
                }`}
              >
                {/* Kop Surat */}
                {(() => {
                  const kop = buildSchoolKopData(school);
                  const showAksara = activeLetter.kopStyle === 'aksara_bali';
                  const hasDinasLogo = Boolean(
                    school.logoDinasUrl && isSafeEmblemUrl(school.logoDinasUrl)
                  );
                  const hasSchoolLogo = Boolean(school.logoUrl && isSafeEmblemUrl(school.logoUrl));
                  return (
                    <div className="flex items-center gap-2 sm:gap-4 border-b-4 border-double border-slate-900 pb-4 print-kop-row print-avoid-break">
                      <div className="w-11 h-11 sm:w-16 sm:h-16 shrink-0 flex items-center justify-center print-kop-emblem">
                        {hasDinasLogo && (
                          <img
                            src={school.logoDinasUrl}
                            alt="Lambang Dinas Pendidikan"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        )}
                      </div>
                      <div className="flex-1 text-center min-w-0">
                        {showAksara && (
                          <p className="font-balinese text-sm text-slate-900">{kop.aksaraPemda}</p>
                        )}
                        <p className="text-sm font-bold uppercase tracking-wide">{kop.pemdaText}</p>
                        {showAksara && (
                          <p className="font-balinese text-xs text-slate-900 mt-0.5">
                            {kop.aksaraDinas}
                          </p>
                        )}
                        <p className="text-xs font-bold uppercase">{kop.dinasDetailText}</p>
                        {showAksara && (
                          <p className="font-balinese text-sm font-semibold text-slate-900 mt-0.5">
                            {kop.aksaraSekolah}
                          </p>
                        )}
                        <p className="text-base font-extrabold uppercase mt-0.5">
                          {kop.sekolahText}
                        </p>
                        {showAksara && kop.aksaraAlamatTelp && (
                          <p className="font-balinese text-[10px] text-slate-700 mt-0.5">
                            {kop.aksaraAlamatTelp}
                          </p>
                        )}
                        <p className="text-[11px] text-slate-600 mt-0.5">{kop.alamatTelpText}</p>
                        {kop.contactLine2 && (
                          <p className="text-[10px] text-slate-500 mt-0.5">{kop.contactLine2}</p>
                        )}
                      </div>
                      <div className="w-11 h-11 sm:w-16 sm:h-16 shrink-0 flex items-center justify-center print-kop-emblem">
                        {hasSchoolLogo && (
                          <img
                            src={school.logoUrl}
                            alt="Lambang Sekolah"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Date & Meta */}
                {activeLetter.kategoriFormat && activeLetter.kategoriFormat !== 'surat_dinas' ? (
                  <div className="text-center space-y-1 py-2">
                    <p className="text-base font-extrabold uppercase tracking-wide underline">
                      {activeLetter.judulDokumen || 'SURAT KETERANGAN'}
                    </p>
                    <p className="text-sm font-mono text-slate-800">
                      Nomor: {activeLetter.nomorSurat}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-col sm:flex-row justify-between gap-4 text-sm print-letter-meta-row print-avoid-break">
                      <div className="space-y-1">
                        <div className="flex gap-2">
                          <span className="w-20 text-slate-600">Nomor</span>
                          <span className="font-mono">: {activeLetter.nomorSurat}</span>
                        </div>
                        <div className="flex gap-2">
                          <span className="w-20 text-slate-600">Sifat</span>
                          <span>: {activeLetter.sifat}</span>
                        </div>
                        <div className="flex gap-2">
                          <span className="w-20 text-slate-600">Lampiran</span>
                          <span>: {activeLetter.lampiran}</span>
                        </div>
                        <div className="flex gap-2">
                          <span className="w-20 text-slate-600">Perihal</span>
                          <span className="font-semibold">: {activeLetter.perihal}</span>
                        </div>
                      </div>
                      <div className="text-sm text-slate-700 shrink-0">
                        {school.kabupatenKota}, {formatTanggalSuratId(activeLetter.tanggalSurat)}
                      </div>
                    </div>

                    <div className="text-sm">
                      <p>{activeLetter.arah === 'keluar' ? 'Kepada Yth.' : 'Pengirim:'}</p>
                      <p className="font-semibold">{activeLetter.tujuanAtauPengirim}</p>
                      <p>di Tempat</p>
                    </div>
                  </>
                )}

                <div className="text-sm leading-relaxed whitespace-pre-line text-slate-800">
                  {activeLetter.isiSurat}
                </div>

                {activeLetter.kategoriFormat && activeLetter.kategoriFormat !== 'surat_dinas' && (
                  <div className="pt-2 flex justify-end text-sm text-slate-700">
                    <div className="w-full max-w-[18rem] sm:w-72 print-letter-sig-box">
                      {activeLetter.kategoriFormat === 'surat_keputusan' ? 'Ditetapkan di' : 'Dikeluarkan di'}:{' '}
                      {school.kabupatenKota}
                      <br />
                      Pada tanggal: {formatTanggalSuratId(activeLetter.tanggalSurat)}
                    </div>
                  </div>
                )}

                {/* Digital Signature Block */}
                <div className="pt-6 flex justify-end print-avoid-break">
                  <div className="w-full max-w-[18rem] sm:w-72 text-sm print-letter-sig-box">
                    <p>Kepala {school.namaSekolah},</p>
                    {activeLetter.digitalSignature ? (
                      <div
                        data-testid="tte-certified-stamp"
                        className="my-3 flex items-center gap-3 p-2.5 border border-blue-200 bg-blue-50/50 rounded-lg"
                      >
                        {qrDataUrl && (
                          <img
                            src={qrDataUrl}
                            alt="QR Sertifikat TTE"
                            className="w-16 h-16 shrink-0 bg-white p-1 border border-slate-200"
                          />
                        )}
                        <div className="text-[11px] leading-snug">
                          <div className="font-semibold text-blue-900">TTE Tersertifikasi</div>
                          <div className="font-mono text-slate-700">
                            {activeLetter.digitalSignature.certificateId}
                          </div>
                          <div className="font-mono text-slate-500">
                            {activeLetter.digitalSignature.algorithm}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="h-16" />
                    )}
                    <p className="font-bold underline">{school.kepalaSekolah}</p>
                    <p className="font-mono text-xs text-slate-700">NIP. {school.nipKepalaSekolah}</p>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[11px] font-mono text-slate-500 print-row print-avoid-break">
                  <span>Kode Barcode: {activeLetter.barcodeCode}</span>
                  <span>Format Cetak: {activeLetter.ukuranKertas} · {activeLetter.kopStyle === 'aksara_bali' ? 'Kop Aksara Bali' : 'Kop Biasa'}</span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        onClose={() => {
          if (!deleting) setPendingDelete(null);
        }}
        onConfirm={async () => {
          if (!pendingDelete || !onDeleteLetter) return;
          setDeleting(true);
          try {
            await onDeleteLetter(pendingDelete.id);
            setPendingDelete(null);
          } finally {
            setDeleting(false);
          }
        }}
        title={role === 'admin' ? 'Hapus Arsip Surat?' : 'Ajukan Hapus Arsip Surat?'}
        message={
          pendingDelete
            ? `Surat nomor "${pendingDelete.nomorSurat}" (${pendingDelete.perihal}) akan ${
                role === 'admin'
                  ? 'dihapus permanen dari arsip sekolah.'
                  : 'diajukan ke Admin / Kepala Sekolah untuk persetujuan penghapusan.'
              }`
            : ''
        }
        confirmLabel={role === 'admin' ? 'Ya, Hapus Surat' : 'Ya, Ajukan Hapus'}
        busy={deleting}
        destructive
      />

      {/* Detail Nomor Surat Terakhir & Penyelarasan Modal */}
      <ModalDialog
        open={seqDetailOpen}
        onClose={() => setSeqDetailOpen(false)}
        title="Detail & Penyelarasan Nomor Surat Terakhir"
        subtitle="Penjelasan sumber nomor surat otomatis serta opsi menyelaraskan acuan sekolah atau edit manual."
        icon={<Info className="w-4 h-4 text-blue-900" />}
        size="lg"
        footer={
          <>
            {nomorManual && (
              <button
                type="button"
                onClick={() => {
                  setNomorManual(false);
                  setSeqDetailOpen(false);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Gunakan Mode Otomatis
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setNomorManual(true);
                if (!manualNumberText) {
                  setManualNumberText(autoGeneratedNumber);
                }
                setSeqDetailOpen(false);
                setTimeout(() => manualNumberInputRef.current?.focus(), 60);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              Edit Manual Nomor Ini
            </button>
            <button
              type="button"
              onClick={() => setSeqDetailOpen(false)}
              className="px-3.5 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-100 cursor-pointer"
            >
              Tutup
            </button>
          </>
        }
      >
        <div className="space-y-4 text-sm">
          {/* Current Active Reason */}
          <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-blue-900">
                Nomor yang Ditawarkan Saat Ini ({nomorManual ? 'Mode Manual' : 'Otomatis'})
              </span>
              <span className="font-mono text-xs font-bold text-slate-900 bg-white border border-blue-200 px-2 py-0.5 rounded">
                {effectiveNomorSurat}
              </span>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed">
              {sequenceInfo.source === 'archive' && sequenceInfo.archiveLastLetter ? (
                <>
                  Sistem melanjutkan otomatis dari arsip surat keluar tertinggi di aplikasi:{' '}
                  <strong className="font-mono text-slate-900">
                    {sequenceInfo.archiveLastLetter.nomorSurat}
                  </strong>{' '}
                  (urutan <strong>#{sequenceInfo.archiveMaxUrut}</strong>
                  {sequenceInfo.archiveLastLetter.nomorManual ? ', dibuat via Edit Manual' : ''}),
                  sehingga nomor surat keluar berikutnya menjadi{' '}
                  <strong className="font-mono text-blue-900">#{sequenceInfo.nextUrut}</strong>.
                </>
              ) : sequenceInfo.source === 'school_setting' ? (
                <>
                  Sistem melanjutkan dari <strong>Nomor Surat Terakhir Sekolah</strong> yang diatur:{' '}
                  <strong className="font-mono text-slate-900">
                    {sequenceInfo.configuredLastLetterNumber ||
                      `Urutan #${sequenceInfo.configuredLastUrut}`}
                  </strong>{' '}
                  (urutan <strong>#{sequenceInfo.configuredLastUrut}</strong>), sehingga pengguna
                  tidak perlu mengulang pembuatan nomor dari 001.
                </>
              ) : (
                <>
                  Belum ada arsip surat keluar maupun nomor terakhir sekolah yang diatur, sehingga
                  penomoran otomatis dimulai dari awal (<strong>001</strong>).
                </>
              )}
            </p>
            {arah === 'masuk' && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 mt-1">
                Anda sedang mencatat <strong>Surat Masuk</strong>. Gunakan tombol{' '}
                <strong>Edit Manual Nomor Ini</strong> jika ingin memasukkan nomor asli dari instansi
                pengirim (surat masuk tidak menggeser urutan surat keluar sekolah).
              </p>
            )}
          </div>

          {/* Breakdown Comparison */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-200 p-3 space-y-1 bg-slate-50/50">
              <div className="text-[11px] font-semibold text-slate-600">
                1. Acuan Nomor Terakhir Sekolah
              </div>
              <div className="font-mono text-xs font-bold text-slate-900">
                {sequenceInfo.configuredLastUrut > 0
                  ? `Urut #${sequenceInfo.configuredLastUrut}`
                  : 'Belum diatur (0)'}
              </div>
              <div className="font-mono text-[11px] text-slate-500 truncate">
                {sequenceInfo.configuredLastLetterNumber || 'Tidak ada contoh nomor tersimpan'}
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-3 space-y-1 bg-slate-50/50">
              <div className="text-[11px] font-semibold text-slate-600">
                2. Surat Keluar Tertinggi di Arsip
              </div>
              <div className="font-mono text-xs font-bold text-slate-900">
                {sequenceInfo.archiveLastLetter
                  ? `${sequenceInfo.archiveLastLetter.nomorSurat} (#${sequenceInfo.archiveMaxUrut})`
                  : 'Belum ada surat keluar'}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {sequenceInfo.archiveLastLetter
                  ? `${sequenceInfo.archiveLastLetter.tanggalSurat} · ${sequenceInfo.archiveLastLetter.perihal}`
                  : 'Nomor surat masuk tidak memengaruhi urutan keluar'}
              </div>
            </div>
          </div>

          {/* Quick Update School Last Letter Number */}
          {onUpdateSchool && (
            <form
              onSubmit={handleSaveSchoolLastSequence}
              className="rounded-xl border border-slate-200 p-4 space-y-3"
            >
              <div>
                <h4 className="text-xs font-bold text-slate-900">
                  Atur / Ubah Nomor Surat Terakhir Sekolah
                </h4>
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Masukkan nomor surat terakhir dari buku agenda sebelumnya agar penomoran
                  berikutnya langsung menyambung.{' '}
                  {role !== 'admin' &&
                    '(Perubahan oleh non-Admin akan dikirim ke Admin untuk persetujuan.)'}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="modal-last-letter-number"
                    className="block text-[11px] font-medium text-slate-700 mb-1"
                  >
                    Nomor Surat Terakhir (Contoh)
                  </label>
                  <input
                    id="modal-last-letter-number"
                    type="text"
                    value={draftLastLetterNumber}
                    onChange={(e) => {
                      const val = e.target.value;
                      const detected = extractSequenceFromLetterNumber(val);
                      setDraftLastLetterNumber(val);
                      if (detected !== null) {
                        setDraftLastUrut(detected);
                      } else if (val.trim() === '') {
                        setDraftLastUrut(0);
                      }
                    }}
                    placeholder={`Contoh: 421.2/145/${school.kodeSuratSekolah || 'SKL'}/XII/2026`}
                    className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label
                    htmlFor="modal-last-letter-seq"
                    className="block text-[11px] font-medium text-slate-700 mb-1"
                  >
                    Nomor Urut Terakhir
                  </label>
                  <input
                    id="modal-last-letter-seq"
                    type="number"
                    min={0}
                    max={999999}
                    step={1}
                    value={draftLastUrut}
                    onChange={(e) => {
                      const parsed = Number.parseInt(e.target.value, 10);
                      setDraftLastUrut(
                        Number.isFinite(parsed) ? Math.max(0, Math.min(999999, parsed)) : 0
                      );
                    }}
                    className="w-full px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-mono text-slate-600">
                  Otomatis berikutnya:{' '}
                  <strong className="text-blue-900">
                    {generateOfficialLetterNumber({
                      klasifikasiKode,
                      nomorUrut:
                        Math.max(
                          Math.max(0, Math.floor(draftLastUrut || 0)),
                          sequenceInfo.archiveMaxUrut
                        ) + 1,
                      kodeSuratSekolah: school.kodeSuratSekolah,
                      tanggalSurat,
                    })}
                  </strong>
                </span>
                <button
                  type="submit"
                  disabled={savingSeq}
                  className="px-3 py-1.5 bg-blue-900 text-white text-xs font-medium rounded-lg hover:bg-blue-800 cursor-pointer"
                >
                  {savingSeq ? 'Menyimpan...' : 'Simpan Nomor Terakhir'}
                </button>
              </div>
            </form>
          )}
        </div>
      </ModalDialog>
    </div>
  );
};
