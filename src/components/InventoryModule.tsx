import React, { useMemo, useState } from 'react';
import { PackagePlus, FileSpreadsheet } from 'lucide-react';
import type { InventoryItem, UserRole } from '../types/school';
import { formatRupiah } from '../utils/schoolLogic';
import { exportToExcel } from '../utils/exportEngine';
import { ExcelImportButton } from './ExcelImportButton';
import { parseInventoryExcelRows, type ImportedInventoryRow } from '../utils/importEngine';
import { ModalSelect } from './ui/ModalSelect';

interface InventoryModuleProps {
  inventory: InventoryItem[];
  role: UserRole;
  onAddInventory: (item: Omit<InventoryItem, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onImportInventory?: (rows: ImportedInventoryRow[]) => Promise<void>;
}

export const InventoryModule: React.FC<InventoryModuleProps> = ({
  inventory,
  role,
  onAddInventory,
  onImportInventory,
}) => {
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [kodeBarang, setKodeBarang] = useState('3.10.01.02.009');
  const [namaBarang, setNamaBarang] = useState('');
  const [kategori, setKategori] = useState<InventoryItem['kategori']>('TIK & Komputer');
  const [jumlah, setJumlah] = useState(1);
  const [satuan, setSatuan] = useState('Unit');
  const [kondisi, setKondisi] = useState<InventoryItem['kondisi']>('Baik');
  const [lokasiRuang, setLokasiRuang] = useState('Ruang Kelas');
  const [sumberDana, setSumberDana] = useState<InventoryItem['sumberDana']>('BOS');
  const [nilaiPerolehan, setNilaiPerolehan] = useState(0);

  const canEdit = role === 'admin' || role === 'operator' || role === 'bendahara';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return inventory;
    return inventory.filter(
      (i) =>
        i.namaBarang.toLowerCase().includes(q) ||
        i.kodeBarang.toLowerCase().includes(q) ||
        i.lokasiRuang.toLowerCase().includes(q)
    );
  }, [inventory, search]);

  const totalNilai = useMemo(
    () => filtered.reduce((acc, item) => acc + item.nilaiPerolehan, 0),
    [filtered]
  );

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    await onAddInventory({
      kodeBarang,
      namaBarang,
      kategori,
      jumlah,
      satuan,
      kondisi,
      lokasiRuang,
      sumberDana,
      nilaiPerolehan,
      tanggalPerolehan: new Date().toISOString().slice(0, 10),
    });
    setNamaBarang('');
    setNilaiPerolehan(0);
    setShowForm(false);
  };

  const handleExport = () => {
    exportToExcel(
      'Inventaris_Sarpras',
      'Inventaris_Barang_Sekolah.xlsx',
      filtered.map((item, idx) => ({
        No: idx + 1,
        Kode_Barang: item.kodeBarang,
        Nama_Barang: item.namaBarang,
        Kategori: item.kategori,
        Jumlah: item.jumlah,
        Satuan: item.satuan,
        Kondisi: item.kondisi,
        Lokasi_Ruang: item.lokasiRuang,
        Sumber_Dana: item.sumberDana,
        Nilai_Perolehan_IDR: item.nilaiPerolehan,
      }))
    );
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Manajemen Inventaris & Sarpras</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Total nilai aset terdata: <span className="font-mono font-semibold text-slate-900">{formatRupiah(totalNilai)}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari barang, kode, ruangan..."
            className="px-3 py-2 text-sm border border-slate-300 rounded-lg w-52"
          />
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-2 px-3.5 py-2 border border-slate-300 bg-white text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-green-700" />
            Ekspor Excel
          </button>
          {canEdit && onImportInventory && (
            <ExcelImportButton
              entityLabel="Inventaris & Sarpras"
              upsertHint="Barang dengan Kode Barang sama akan diperbarui jumlah, kondisi, dan nilainya."
              parseRows={parseInventoryExcelRows}
              getPreviewText={(r) => `${r.kodeBarang} · ${r.namaBarang} (${r.jumlah} ${r.satuan})`}
              onConfirmImport={onImportInventory}
            />
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-blue-900 text-white text-sm font-medium rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              <PackagePlus className="w-4 h-4" />
              {showForm ? 'Tutup Formulir' : 'Catat Aset'}
            </button>
          )}
        </div>
      </div>

      {showForm && canEdit && (
        <form onSubmit={handleAdd} className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Kode Barang (BMD)</label>
            <input
              required
              type="text"
              value={kodeBarang}
              onChange={(e) => setKodeBarang(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Barang / Aset</label>
            <input
              required
              type="text"
              value={namaBarang}
              onChange={(e) => setNamaBarang(e.target.value)}
              placeholder="Contoh: Printer LaserJet Sekolah"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
            <ModalSelect
              modalTitle="Pilih Kategori Aset"
              value={kategori}
              onChange={(val) => setKategori(val as InventoryItem['kategori'])}
              options={[
                { value: 'TIK & Komputer', label: 'TIK & Komputer' },
                { value: 'Mebelair', label: 'Mebelair' },
                { value: 'Laboratorium', label: 'Laboratorium' },
                { value: 'Perpustakaan', label: 'Perpustakaan' },
                { value: 'Sarpras Lainnya', label: 'Sarpras Lainnya' },
              ]}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Jumlah & Satuan</label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={1}
                value={jumlah}
                onChange={(e) => setJumlah(Number(e.target.value))}
                className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                value={satuan}
                onChange={(e) => setSatuan(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Kondisi & Sumber</label>
            <div className="grid grid-cols-2 gap-2">
              <ModalSelect
                modalTitle="Pilih Kondisi Barang"
                value={kondisi}
                onChange={(val) => setKondisi(val as InventoryItem['kondisi'])}
                options={[
                  { value: 'Baik', label: 'Baik' },
                  { value: 'Rusak Ringan', label: 'Rusak Ringan' },
                  { value: 'Rusak Berat', label: 'Rusak Berat' },
                ]}
              />
              <ModalSelect
                modalTitle="Pilih Sumber Dana"
                value={sumberDana}
                onChange={(val) => setSumberDana(val as InventoryItem['sumberDana'])}
                options={[
                  { value: 'BOS', label: 'BOS' },
                  { value: 'APBD', label: 'APBD' },
                  { value: 'Komite', label: 'Komite' },
                  { value: 'Hibah', label: 'Hibah' },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Lokasi Ruang</label>
            <input
              type="text"
              value={lokasiRuang}
              onChange={(e) => setLokasiRuang(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nilai Perolehan (Rp)</label>
            <input
              type="number"
              min={0}
              value={nilaiPerolehan}
              onChange={(e) => setNilaiPerolehan(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div className="md:col-span-4 flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 bg-blue-900 text-white text-sm font-medium rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              Simpan Barang Inventaris
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Kode · Nama Barang</th>
                <th className="py-3 px-4">Kategori</th>
                <th className="py-3 px-4">Jumlah</th>
                <th className="py-3 px-4">Kondisi</th>
                <th className="py-3 px-4">Ruang · Sumber</th>
                <th className="py-3 px-4 text-right">Nilai Aset</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900">{item.namaBarang}</div>
                    <div className="font-mono text-xs text-slate-500">{item.kodeBarang}</div>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-700">{item.kategori}</td>
                  <td className="py-3 px-4 font-mono text-xs tabular-nums">
                    {item.jumlah} {item.satuan}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`text-xs font-medium ${
                        item.kondisi === 'Baik'
                          ? 'text-green-700'
                          : item.kondisi === 'Rusak Ringan'
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }`}
                    >
                      {item.kondisi}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {item.lokasiRuang} · {item.sumberDana}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums font-medium text-slate-900">
                    {formatRupiah(item.nilaiPerolehan)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
