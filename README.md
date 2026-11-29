# Dashboard Kelas AJAR ICCN

Dashboard kurasi dan produksi **Kelas AJAR** (akademi belajar) Indonesia Creative Cities Network: usulan topik, jadwal, narasumber, rundown, laporan, dan cetak PDF, dipetakan ke 11 Jurus Catha Ekadasa, 10 Prinsip Kota Kreatif, dan Hexa-Helix.

Halaman: https://rudichaniago.github.io/kelas-ajar-iccn/

## Peran
| Peran | Cara mendapatkan | Bisa apa |
|---|---|---|
| Tamu | Membuka halaman tanpa masuk | Melihat topik, jadwal, rundown, laporan |
| Anggota | Daftar/masuk lewat tombol di panel samping | Mengirim usulan topik, narasumber (kontak tersimpan privat), dukungan, masukan |
| PIC | Akun yang `user_id`-nya ada di tabel `public.pic` | Kurasi, jadwal, rundown, laporan, PDF, melihat kontak narasumber |

Menambah PIC (SQL Editor Supabase):
```sql
insert into public.pic (user_id, catatan)
select id, 'PIC' from auth.users where email = 'email-pic@contoh.id';
```

## Arsitektur
- `index.html` : dashboard (statis, GitHub Pages)
- `supabase-shim.js` : jembatan ke Supabase (auth email+sandi, tabel `docs`, realtime)
- `config.js` : URL proyek dan kunci *publishable* (aman di klien; akses dijaga Row Level Security)
- `supabase/schema.sql` : skema tabel dan kebijakan RLS

Fitur saran AI dari versi artifact Claude dinonaktifkan di versi ini.
