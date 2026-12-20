import { describe, it, expect } from 'vitest';
import { filterModalSelectOptions } from './ModalSelect';
import { inferNotificationMeta } from './NotificationModal';

describe('Modal pop-up helpers', () => {
  it('filters ModalSelect options by label, description, and group case-insensitively', () => {
    const options = [
      { value: 'sk', label: 'SK Pembagian Tugas', description: 'Keputusan resmi', group: 'Kepegawaian' },
      { value: 'ket', label: 'Surat Keterangan Siswa', description: 'Aktif belajar', group: 'Kesiswaan' },
      { value: 'und', label: 'Undangan Rapat', description: 'Pertemuan wali', group: 'Umum' },
    ];

    expect(filterModalSelectOptions(options, '')).toHaveLength(3);
    expect(filterModalSelectOptions(options, 'siswa')).toHaveLength(1);
    expect(filterModalSelectOptions(options, 'aktif belajar')[0].value).toBe('ket');
    expect(filterModalSelectOptions(options, 'kepegawaian')[0].value).toBe('sk');
    expect(filterModalSelectOptions(options, 'tidak-ada')).toHaveLength(0);
  });

  it('infers clear notification modal variant and title from message text', () => {
    expect(inferNotificationMeta('Data siswa ditambahkan & terenkripsi.')).toEqual({
      title: 'Berhasil Diproses',
      variant: 'success',
    });
    expect(inferNotificationMeta('Data siswa dihapus.')).toEqual({
      title: 'Pemberitahuan Penting',
      variant: 'warning',
    });
    expect(inferNotificationMeta('Gagal memuat data.')).toEqual({
      title: 'Perlu Perhatian',
      variant: 'error',
    });
  });
});
