import React, { useEffect, useMemo } from 'react';
import { Search, Users, UserCheck, FileText, Package, Wallet, X } from 'lucide-react';
import type { SchoolDatabaseSnapshot } from '../types/school';

interface QuickSearchPaletteProps {
  query: string;
  onQueryChange: (q: string) => void;
  data: SchoolDatabaseSnapshot;
  onSelectTab: (tab: string) => void;
  onClose: () => void;
}

export const QuickSearchPalette: React.FC<QuickSearchPaletteProps> = ({
  query,
  onQueryChange,
  data,
  onSelectTab,
  onClose,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const items: Array<{
      id: string;
      category: string;
      title: string;
      subtitle: string;
      tab: string;
      icon: React.ComponentType<{ className?: string }>;
    }> = [];

    for (const s of data.students) {
      if (
        s.nama.toLowerCase().includes(q) ||
        s.nisn.includes(q) ||
        s.nik.includes(q) ||
        s.alamat.toLowerCase().includes(q)
      ) {
        items.push({
          id: s.id,
          category: 'Siswa',
          title: s.nama,
          subtitle: `NISN ${s.nisn} · Rombel ${s.rombel}`,
          tab: 'siswa',
          icon: Users,
        });
      }
    }

    for (const st of data.staff) {
      if (
        st.nama.toLowerCase().includes(q) ||
        st.nipAtauNipppk.includes(q) ||
        st.jabatan.toLowerCase().includes(q)
      ) {
        items.push({
          id: st.id,
          category: 'Pegawai',
          title: st.nama,
          subtitle: `${st.jabatan} · ${st.statusKepegawaian}`,
          tab: 'pegawai',
          icon: UserCheck,
        });
      }
    }

    for (const l of data.letters) {
      if (
        l.perihal.toLowerCase().includes(q) ||
        l.nomorSurat.toLowerCase().includes(q) ||
        l.barcodeCode.toLowerCase().includes(q) ||
        l.tujuanAtauPengirim.toLowerCase().includes(q)
      ) {
        items.push({
          id: l.id,
          category: `Surat ${l.arah}`,
          title: l.perihal,
          subtitle: `${l.nomorSurat} · ${l.status}`,
          tab: 'surat',
          icon: FileText,
        });
      }
    }

    for (const inv of data.inventory) {
      if (
        inv.namaBarang.toLowerCase().includes(q) ||
        inv.kodeBarang.toLowerCase().includes(q) ||
        inv.lokasiRuang.toLowerCase().includes(q)
      ) {
        items.push({
          id: inv.id,
          category: 'Inventaris',
          title: inv.namaBarang,
          subtitle: `${inv.kodeBarang} · ${inv.lokasiRuang}`,
          tab: 'inventaris',
          icon: Package,
        });
      }
    }

    for (const f of data.finance) {
      if (
        f.uraian.toLowerCase().includes(q) ||
        f.nomorBukti.toLowerCase().includes(q) ||
        f.sumberDana.toLowerCase().includes(q)
      ) {
        items.push({
          id: f.id,
          category: 'Keuangan',
          title: f.uraian,
          subtitle: `${f.nomorBukti} · ${f.sumberDana}`,
          tab: 'keuangan',
          icon: Wallet,
        });
      }
    }

    return items.slice(0, 12);
  }, [query, data]);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-start justify-center pt-20 p-4 animate-modal-backdrop"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Pencarian cepat data sekolah"
        className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden animate-modal-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            autoFocus
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Cari cepat siswa, pegawai, nomor surat, kegiatan, inventaris, atau keuangan..."
            className="flex-1 text-sm text-slate-900 focus:outline-none"
          />
          <button
            type="button"
            aria-label="Tutup pencarian cepat"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
          {!query.trim() ? (
            <div className="p-6 text-center text-xs text-slate-500">
              Ketik nama individu, NISN, NIP/NIPPPK, nomor surat, kode barcode, atau kegiatan sekolah.
            </div>
          ) : results.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              Tidak ditemukan data untuk "{query}".
            </div>
          ) : (
            results.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={`${item.category}-${item.id}`}
                  type="button"
                  onClick={() => {
                    onSelectTab(item.tab);
                    onClose();
                  }}
                  className="w-full text-left px-4 py-3 hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className="w-4 h-4 text-blue-900 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">{item.title}</div>
                      <div className="text-xs text-slate-500 truncate">{item.subtitle}</div>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-slate-500 shrink-0">
                    {item.category}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
