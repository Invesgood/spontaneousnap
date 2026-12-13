# spontaneous snaps

Website galeri foto pribadi. Foto asli disimpan **tanpa kompresi**, sedangkan galeri memakai versi WebP berkualitas tinggi supaya tetap cepat.

**Stack:** Astro (Node) · Tailwind CSS · sharp · SQLite (`node:sqlite`) · Cloudflare R2 atau disk server · Caddy

## Cara kerja foto

Setiap foto yang diupload disimpan dalam 3 versi:

| Versi | Ukuran | Dipakai untuk |
|---|---|---|
| `private/` | file asli, byte-per-byte sama (hanya kalau membawa data lokasi) | tombol **Unduh asli** di admin |
| `originals/` | file asli; kalau ada GPS, salinan tanpa data lokasi | tombol **Original ↗** |
| `full/` | sisi terpanjang 2560px, WebP q92 | lightbox |
| `grid/` | sisi terpanjang 1200px, WebP q90 | galeri |

Color profile (ICC) dipertahankan, jadi warna foto Display P3 dari iPhone atau kamera tetap akurat. Orientasi EXIF dikoreksi otomatis. Info kamera (body, lensa, aperture, shutter, ISO) dan tanggal pemotretan dibaca dari EXIF.

**Privasi lokasi.** Foto yang membawa data GPS disimpan dua kali: file asli yang persis di `private/` (tidak bisa diakses publik, hanya diunduh lewat admin) dan salinan di `originals/` yang bagian GPS-nya dikosongkan. Data gambarnya tidak di-encode ulang, jadi kualitasnya sama persis. Versi WebP (`full/`, `grid/`) memang tidak membawa EXIF sama sekali. Titik di peta hero dibulatkan sekitar 10 km.

> Foto HEIC belum didukung. Di iPhone: Settings → Camera → Formats → **Most Compatible**, atau ekspor sebagai JPEG.

## Jalankan di laptop

Butuh Node.js 24 (`nvm use` akan membaca `.nvmrc`).

```sh
nvm use
npm install
cp .env.example .env      # lalu isi ADMIN_PASSWORD dan SESSION_SECRET
npm run dev
```

- Galeri: http://localhost:4321
- Admin: http://localhost:4321/admin

Tanpa variabel R2, foto disimpan di `data/media/` dan database di `data/snaps.sqlite`.

## Struktur

```
src/
  pages/index.astro          galeri + lightbox
  pages/admin/               login + upload/kelola foto
  pages/api/admin/           login, logout, upload, edit caption, hapus
  pages/media/[...path].ts   menyajikan foto dari disk (mode lokal)
  lib/images.ts              proses foto (sharp + EXIF)
  lib/storage.ts             R2 atau disk lokal
  lib/db.ts                  SQLite
  styles/global.css          palet warna dan font
deploy/                      Caddyfile + service systemd
```

Palet warna ada di `src/styles/global.css`: `ink #01161E`, `deep #124559`, `slate #598392`, `sage #AEC3B0`, `cream #EFF6E0`.

## Pakai Cloudflare R2 (opsional)

1. Di dash.cloudflare.com → **R2** → buat bucket, misalnya `spontaneousnaps`.
2. Bucket → **Settings → Custom Domains** → hubungkan domain, misalnya `img.domainmu.com` (domain harus sudah di Cloudflare).
3. **R2 → Manage API Tokens** → buat token dengan izin **Object Read & Write** untuk bucket itu.
4. Isi di `.env`: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL=https://img.domainmu.com`.

Foto yang sudah diupload ke disk **tidak** otomatis pindah ke R2. Tentukan pilihannya sebelum mulai mengisi galeri.

## Deploy ke VPS (Ubuntu 24.04)

```sh
# 1. Install Node 24 dan Caddy
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo bash -
sudo apt install -y nodejs caddy

# 2. User khusus + kode
sudo useradd --system --create-home --shell /usr/sbin/nologin snaps
sudo mkdir -p /var/www/spontaneousnaps && sudo chown snaps: /var/www/spontaneousnaps
# salin project ke /var/www/spontaneousnaps (git clone / rsync), lalu:
cd /var/www/spontaneousnaps
sudo -u snaps cp .env.example .env    # isi: SITE_URL, ADMIN_PASSWORD, SESSION_SECRET, DATA_DIR=/var/www/spontaneousnaps/data
sudo -u snaps npm ci
sudo -u snaps npm run build           # SITE_URL harus sudah terisi sebelum build

# 3. Jalankan sebagai service
sudo cp deploy/spontaneousnaps.service /etc/systemd/system/
sudo systemctl enable --now spontaneousnaps

# 4. Caddy (edit domain di file dulu)
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo systemctl reload caddy

# 5. Firewall
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
```

Update setelah ada perubahan kode: tarik kode baru → `npm ci && npm run build` → `sudo systemctl restart spontaneousnaps`.

**Cloudflare di depan VPS:** arahkan DNS domain ke IP VPS dengan proxy (awan oranye) aktif, dan set SSL ke **Full (strict)**. Paket gratis membatasi upload maksimal 100 MB per file.

## Backup

Yang perlu di-backup hanya folder `data/` (database dan foto, kalau mode disk), plus file `.env`. Contoh:

```sh
rsync -av user@vps:/var/www/spontaneousnaps/data/ ~/Backup/spontaneousnaps/
```
# spontaneousnap
