# GegeTerminal · Stillwater Demo

Demo portofolio dari renderer GegeTerminal Desktop Windows x64 Portable. Ikon, CSS, toolbar, chart, dunia Stillwater, dan aset diambil dari paket desktop. Data chart, posisi, kalender, dan hasil trading diproses lokal di browser.

## Buka demo

1. Ekstrak seluruh ZIP ke satu folder.
2. Buka `index.html` dari folder hasil ekstrak di Edge atau Chrome.

Gunakan tombol **BUY** atau **SELL** di toolbar biasa. Buka **Skenario** untuk memilih **Simulasikan TP**, **Simulasikan SL**, atau **Tutup netral**. Hasil simulasi dipilih manual dan memakai nominal P/L contoh. Level SL/TP yang diisi pada chart atau toolbar ditampilkan sebagai level latihan.

Untuk boss, pilih CPI (Scylla), NFP (Jörmungandr), atau Core PCE (Leviatan) di **Skenario**. Klik **Boss Entrance**, tunggu boss naik, lalu gunakan **BUY** atau **SELL** untuk memancing dengan tarikan berat. Gunakan **Boss Escape** setelah posisi selesai untuk mengakhiri event aktif.

Untuk mencoba pending, gunakan tool Long/Short dan tempatkan order dari editor chart. Pilih **Isi pending** di **Skenario** untuk memicu entry. **Posisi / pending** dipakai untuk mengelola order dan proteksi.

Posisi dan hasil trade berlaku selama sesi halaman. Gambar chart dan catatan jurnal tersimpan pada browser jika penyimpanan lokal tersedia. Folder `demo-source` berisi simulator lokal dan lisensi pustaka.

## Publikasikan di GitHub Pages

Commit seluruh isi folder hasil ekstrak sehingga `index.html`, `.nojekyll`, dan folder `assets` berada di root. Dalam **Settings → Pages**, pilih **Deploy from a branch → main → /(root)**. Setelah Pages aktif, gunakan URL-nya untuk tombol **Try Live Demo** di portofolio.

Lihat [kredit aset](./credits.html) sebelum mendistribusikan aset publik.
