# Sweet Choco — Cost & Menu Studio

Aplikasi web/PWA local-first untuk usaha kuliner. Dirancang ulang menggunakan tema coklat, karamel, dan putih hangat serta mendukung tampilan desktop dan iPhone.

## Fitur
- Dashboard ringkasan total menu, margin, HPP real, dan harga jual rata-rata.
- Master bahan baku dengan harga beli, kuantitas pembelian, satuan, dan biaya per satuan.
- Daftar menu dan resep per porsi; biaya bahan dihitung dari komposisi resep.
- Rincian HPP bahan, kemasan, overhead, profit, dan margin.
- Rekomendasi harga impas, harga aman, dan harga optimal.
- Simulasi harga GoFood, GrabFood, dan ShopeeFood berdasarkan fee yang disetel pengguna.
- Bundling multi-menu dengan diskon, HPP total, profit, dan margin paket.
- Pengaturan overhead, target margin, pembulatan harga, dan fee marketplace.
- Ekspor laporan CSV serta backup/restore JSON.
- PWA installable, cache offline, IndexedDB, dan layout mobile dengan bottom navigation.

## Menjalankan secara lokal
Butuh browser modern. Jalankan melalui server lokal (PWA/Service Worker membutuhkan localhost atau HTTPS):

```bash
python3 -m http.server 8000
```

Buka `http://localhost:8000`.

## Deploy GitHub Pages
Upload semua file dan folder di dalam paket ini ke direktori root repository Pages. Untuk repository project site seperti `https://username.github.io/nama-repo/`, semua aset sudah menggunakan path relatif (`./...`) agar CSS, JavaScript, manifest, ikon, dan Service Worker dapat ditemukan.

## Penyimpanan
Data disimpan di IndexedDB browser pada perangkat yang digunakan. Backend dan akun tidak diperlukan. Data tidak otomatis tersinkronisasi ke perangkat lain. Gunakan backup JSON secara berkala.

## Catatan kalkulasi
- HPP dasar = biaya bahan resep + kemasan.
- HPP real = HPP dasar × (1 + persentase overhead).
- Profit offline = harga jual offline − HPP real.
- Margin = profit ÷ harga jual × 100%.
- Harga marketplace dihitung dari HPP real ÷ (1 − fee platform − target margin), kemudian dibulatkan ke atas.

Angka fee marketplace harus disesuaikan pengguna karena dapat berbeda menurut merchant, wilayah, kontrak, dan program promosi. Simulasi bukan konfirmasi fee aktual dari platform.
