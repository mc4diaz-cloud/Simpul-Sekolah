import React, { useRef, useState } from 'react';
import { Upload, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { readRawExcelRows, type ExcelParseResult } from '../utils/importEngine';

interface ExcelImportButtonProps<T> {
  label?: string;
  entityLabel: string;
  upsertHint: string;
  parseRows: (rawRows: Array<Record<string, unknown>>) => ExcelParseResult<T>;
  getPreviewText: (row: T) => string;
  onConfirmImport: (rows: T[]) => Promise<void>;
}

export function ExcelImportButton<T>({
  label = 'Impor Excel',
  entityLabel,
  upsertHint,
  parseRows,
  getPreviewText,
  onConfirmImport,
}: ExcelImportButtonProps<T>) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [parsed, setParsed] = useState<ExcelParseResult<T> | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParseError(null);
    setFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      const rawRows = readRawExcelRows(buffer);
      const result = parseRows(rawRows);
      setParsed(result);
    } catch {
      setParseError('File Excel tidak dapat dibaca. Pastikan formatnya .xlsx, .xls, atau .csv yang valid.');
      setParsed(null);
    }
  };

  const handleConfirm = async () => {
    if (!parsed || parsed.rows.length === 0) return;
    setImporting(true);
    try {
      await onConfirmImport(parsed.rows);
      setParsed(null);
      setFileName('');
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Gagal mengimpor data.');
    } finally {
      setImporting(false);
    }
  };

  const closePreview = () => {
    setParsed(null);
    setParseError(null);
    setFileName('');
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={handleFileChange}
      />

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
      >
        <Upload className="w-4 h-4 text-blue-900" />
        {label}
      </button>

      {(parsed || parseError) && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Konfirmasi Impor Excel — {entityLabel}
                </h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5 truncate">{fileName}</p>
              </div>
              <button
                type="button"
                aria-label="Tutup pratinjau impor"
                onClick={closePreview}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {parseError ? (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{parseError}</span>
              </div>
            ) : (
              parsed && (
                <>
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                      <CheckCircle2 className="w-4 h-4 text-green-700" />
                      <span>{parsed.rows.length} baris valid siap diperbarui / ditambahkan</span>
                    </div>
                    <p className="text-slate-600">{upsertHint}</p>
                    {parsed.skippedCount > 0 && (
                      <p className="text-amber-700">
                        {parsed.skippedCount} baris kosong/tidak lengkap dilewati.
                      </p>
                    )}
                  </div>

                  {parsed.rows.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-slate-700">
                        Pratinjau Data ({Math.min(5, parsed.rows.length)} baris pertama):
                      </div>
                      <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-xs max-h-48 overflow-y-auto">
                        {parsed.rows.slice(0, 5).map((row, idx) => (
                          <li key={idx} className="px-3 py-2 text-slate-800 truncate">
                            {idx + 1}. {getPreviewText(row)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )
            )}

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={closePreview}
                className="px-4 py-2 border border-slate-300 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              {parsed && parsed.rows.length > 0 && (
                <button
                  type="button"
                  disabled={importing}
                  onClick={handleConfirm}
                  className="px-4 py-2 bg-blue-900 text-white text-xs font-semibold rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {importing ? 'Memproses Impor...' : `Terapkan Impor (${parsed.rows.length} Baris)`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
