# Riwayat Lengkap & Rinci Pengembangan Proyek — Office Agents 3D

> **Tujuan Dokumen:** Catatan kronologis super rinci dari seluruh pekerjaan, keputusan arsitektur, temuan bug & perbaikannya, hasil uji, status Git, hingga kondisi server & AI terkini sepanjang sesi pengembangan proyek **Office Agents 3D** (November – Desember 2026). Cocok dijadikan dokumen *handover* penuh untuk sesi chat baru di workspace Arch Linux (`/home/kai/projek/office`).
>
> **Terakhir Diperbarui:** 11 Desember 2026  
> **Repositori GitHub:** `https://github.com/Muhayara/office-agents` (branch `main`)  
> **Domain Demo Statis (Cloudflare Pages):** `https://office.muhayara.my.id`  
> **Workspace Aktif (Arch Linux):** `/home/kai/projek/office` *(migrasi dari Windows `P:\gemini-lab\office`)*  
> **Author Git:** `Muhayara <hafizhajah777@gmail.com>` *(tanpa embel-embel agen `[by ...]` dan tanpa `Co-authored-by` untuk commit terbaru)*

---

## 1. Gambaran Umum Proyek Saat Ini

**Office Agents 3D** (berganti nama dari *Office Agents 2.5D* pada 19 November 2026) adalah simulasi kantor virtual 3D interaktif berbasis **Three.js** (`workspace/office-next`) yang terhubung dengan mesin simulasi dunia otoritatif (`@office/world`), backend multi-agen (`@office/server` + SQLite WAL + MCP), dan Meja Dispatch klasik (`@office/web`).

### 10 Agen AI Spesialis
Raka (Manajer Proyek), Sari (Peneliti & Analis), Dimas (Penulis Dokumen & Copy), Bima (Programmer Utama), Gita (Game Dev 3D), Tari (Desainer UI/UX & Ruang), Wulan (Artis Visual & Teknis), Laras (Reviewer & QA), Fajar (Penguji Visual), dan Satria (Auditor Keamanan).

### Batasan File Lokal (Tidak Masuk Git / `.gitignore`)
- `workspace/office-next/tools/3d-generator/` — Generator HTML 3D privat untuk mengekspor file `.glb`.
- `workspace/office-next/tools/models-raw/` — Cadangan GLB mentah (~33 MB) sebagai sumber proses ulang `npm run optimize:models`.
- `.env` & `data/` — Kredensial, API key, token CEO, dan database SQLite lokal.

---

## 2. Kronologi Rinci Seluruh Pekerjaan

### Fase 1 — Penyelesaian Lantai 1 (16/16 Zona + Jalan Utama, Tahap 1–6)
Seluruh denah master `blueprint-lantai-1-v6.2.html` (38 × 18,4 m; koordinat dunia X `-7..31`, Z `-5..13,4`) telah dibangun tuntas dalam 6 tahap:

1. **Tahap 1 — Arsitektur Bus & Ruang Rapat (`e641c5f`):**
   - `Room_MainWorkspace` (0,0), `Corridor_MainBus` / Jalan Utama 38 × 2,4 m (12, 6,2), `Room_MeetingFoyer` (11, 4), `Room_Boardroom_10p` (11, -1).
   - Mekanisme rapat `/rapat` / pesan ke `all`: keberangkatan bertahap (0,9 dtk), door mutex, kursi 5+5 yang berputar menghadap TV 85" selama 13 detik.
2. **Tahap 2 — Ruang Manajer & Pantry Café (`8ed6333`):**
   - `Room_ManagerOffice` (meja L walnut Raka, KPI TV 55" live canvas, rak buku) & `Room_PantryCafe` (Coffee Bar, antrean kopi 4 slot FIFO, bar island 4 stool, recycle bin).
3. **Tahap 3 — Lobi, Lounge, & Ruang Server (`73166ff`, `9dda401`, `81ea69a`, `ccd2523`):**
   - `Room_LobbyReception` (kios direktori live, pintu geser kaca otomatis), `Room_LoungeRelax` (L-sofa 3 kursi, lampu arc, rak majalah), `Room_ServerIT` (2 rak 42U dipindah dari ruang kerja, CRAC, layar NOC animasi, pintu baja ayun dengan keypad RFID).
   - 3 prompt 3D tambahan Tahap 3 (`Office_Lobby_Side_Table`, `Office_Plant_Areca_Palm`, `Office_Lounge_Magazine_Rack`) + integrasi GLB.
4. **Tahap 4 — Collaboration Commons & Digital Garden (`c337d4a`, `a088150`):**
   - `Room_CollabCommons` (meja kolaborasi 3,2 × 1,2 m dengan 6 kursi, booth akustik, papan tulis) & `Room_DigitalGarden` (green wall sisi utara agar rak server tetap terlihat, zen fountain dengan overlay air animasi, bangku teak 3 kursi, fiddle leaf fig).
   - 6 generator 3D HTML Tahap 4 selesai dan lulus cek kontrak (termasuk perbaikan batu yang tampak "retak" dan mulut pancuran fountain tepat di `(0.03, 0.655, 0.05)`).
5. **Tahap 5 — Workshop, Information Wall, & Collaboration Pods (`cab99d1`):**
   - `Room_WorkshopTraining` (panggung walnut, podium, layar 85" skala 0,88, 2 meja training rotY `+90°` agar modesty panel tidak menghalangi kaki peserta).
   - `Room_InfoWall` (layar komando 3,8 m `InfoWall_Main_Screen` dengan mode data live vs `SIMULASI`, papan kanban `InfoWall_Kanban_Board`).
   - `Room_CollabPods` (2 diner pod berhadapan, `Pod_Occupancy_LED` hijau/amber).
   - 5 generator 3D HTML Tahap 5 selesai, lulus cek kontrak, dan terverifikasi di scene.
   - Rutinitas baru: sesi Workshop (pembicara + 2–4 peserta), cek InfoWall, dan pair huddle di Pods (di mode live, pasangan yang baru saling kirim pesan otomatis menuju pod saat keduanya idle; tanpa batas kepadatan).
6. **Tahap 6 — Studio Content, Focus Pods, & Digital Access Hub (`f53bc44` — Lantai 1 100% Selesai):**
   - `Room_StudioContent`: cyclorama green screen, rig kamera + softbox, meja produksi/editing (kursi digeser lebih dekat ke keyboard), lampu `"ON AIR"` menyala saat talent berdiri di tanda ✕ (pose baru `present`).
   - `Room_FocusPods`: 2 solo pod diputar **45°** menghadap kamera isometrik SE (agar agen yang duduk & monitornya tidak tertutup sirip depan), lampu `Focus_Status_LED` hijau ↔ merah koral, agen berdiri di mulut bilik dulu sebelum duduk.
   - `Room_AccessHub`: portal lift, totem peta 16 zona (`Access_Map_Screen`), tangga Lantai 2 dipindah ke kuadran **timur laut** dengan rotY `π` (di posisi tenggara rencana awal, bordesnya menutupi pembaca totem).
   - Semua 7 GLB Tahap 6 dimuat dan diverifikasi; semua dinding kaca sementara & pintu `"Segera"` di Lantai 1 dihapus.
   - Perbaikan tambahan: tulisan `"COLLABORATION COMMONS"` kini memudar penuh (`fadeHide`) agar tidak menimpa green screen Studio saat mode dollhouse.
   - Uji: typecheck 4 workspace lulus, 64/64 tes lulus, simulasi 600 detik tanpa tabrakan/macet.

---

### Fase 2 — Optimasi Performa 3D & Kompresi Aset (`5eb9451`)
Dilaksanakan untuk memastikan rendering mulus pada GPU terintegrasi (Intel UHD Graphics):

| Metrik | Sebelum | Mode Grafis Hemat (Default) | Mode Grafis Tinggi |
| :--- | :---: | :---: | :---: |
| **Draw calls / frame** | 11.718 | **±1.300** (-89%) | **±1.700** (-85%) |
| **PointLight real-time** | 36 | **0** (*light pools* + *contact shadows*) | **3** (mengikuti fokus kamera + shadow matahari 1024) |
| **Total ukuran 56 GLB** | 33 MB | **7,9 MB** (Meshopt + WebP ≤ 1024 px) | **7,9 MB** |
| **Frame time (headless)** | ±104 ms | **±13 ms** | **±25 ms** |
| **Freeze buka halaman** | 2,9 dtk | **0,76 dtk** | — |

**Arsitektur Optimasi yang Diterapkan:**
- **Toggle HUD `Grafis: Hemat / Tinggi`** (`src/stage/graphics.ts`, tersimpan di `localStorage`, ganti langsung tanpa reload).
- **Adaptive FPS (Mode Hemat):** 60 FPS saat kamera bergerak (+1,5 dtk), turun ke 30 FPS saat diam.
- **Pengganti 36 Lampu (`src/stage/groundFx.ts`):** `lightAnchor()` menghasilkan *LightPools* (satu `InstancedMesh` aditif di lantai) + `DeskGlows` untuk pendar monitor + `ContactShadows` blob di bawah perabot & avatar.
- **Pipeline GLB (`npm run optimize:models` / `workspace/office-next/scripts/optimize-models.mjs`):** Menggabungkan mesh secara aman sambil melindungi node kontrak interaktif (`KEEP_NAMES` / `KEEP_PATTERNS`: `Chair_Swivel`, `InfoWall_Main_Screen`, `Pod_Occupancy_LED`, `Focus_Status_LED`, `Access_Map_Screen`, dll.), menyatukan material polos, konversi WebP ≤ 1024 px, dan kompresi Meshopt. File asli dicadangkan di `tools/models-raw/` agar proses idempoten dan tidak menurunkan kualitas WebP.
- **Two-Wave Progressive Loading:** Gelombang 1 memuat ruangan utama (4 paralel); Gelombang 2 memuat ruangan sekunder saat browser senggang (2 paralel) atau langsung dipromosikan saat pengguna memilih ruangan di dropdown *Fokus*. Setiap template dikompilasi di latar via `renderer.compileAsync`.
- **Optimasi lain:** Meja dibangun sekali (bukan 3×), `backdrop-filter` dihapus dari speech bubble & legenda, layar NOC/InfoWall hanya digambar ulang saat berada di dalam frustum kamera, dan `Office_Glass_Corridor.glb` yang tak terpakai dihapus.
- **Workaround Build Windows:** Ditemukan bug antivirus mengunci `%TEMP%\esbuild-*` pada chunk > 1 MB; diatasi dengan mengarahkan `$env:TEMP`/`$env:TMP` ke folder lokal `.esbuild-tmp` saat build di Windows.
- **Verifikasi Deploy Cloudflare Pages:** Dicek via DNS & `curl` bahwa `https://office.muhayara.my.id` aktif (`200 OK`, CDN Cloudflare Singapore `SIN`), menyajikan build terbaru secara otomatis dari branch `main` dengan cache GLB 7 hari (`max-age=604800`).

---

### Fase 3 — Konsep FPV, Kustomisasi Karakter, & Keputusan Mandiri dari 9router / Root HP
- Disusun dokumen ide & arsitektur gabungan: `workspace/office-next/docs/ide-fpv-kustomisasi-dan-gemini-ai.md`.
- **Keputusan Produk CEO:**
  1. Pengunjung **tanpa login** hanya bisa memakai **FPV Agen (Spectator Mode)** — tidak boleh menggerakkan agen karena agen adalah pekerja otonom dengan tugas nyata.
  2. Pengguna **login** dapat membuat karakter 3D kustom di **Avatar Studio** dan menjelajah kantor secara bebas dengan kontrol **FPV / TPV**.
  3. **Rencana me-root HP dibatalkan** (karena risiko keamanan/m-banking, baterai cepat kembung, dan server rentan putus) dan beralih ke **Google Gemini API Free Tier (Multi-Key Pool)** agar mandiri dari 9router lokal.
- **Strategi Hemat Kuota Claude Code:** Disepakati pola pembaruan `CLAUDE.md` secara bertahap dan ringkas (1–3 baris poin inti) di setiap langkah penting agar memori proyek aman meski sesi baru dibuka (CEO memilih tetap menggunakan Opus 5.5 xhigh).

---

### Fase 4 — Implementasi Roadmap FPV, Shared World, Auth, Rig v2, EyeCam, Avatar Studio, & Explorer (F0–F6)

Seluruh rincian teknis dan bukti uji tercatat di ledger `workspace/office-next/docs/rencana-fpv-dan-kustomisasi-karakter.md` §10.1–§10.18:

1. **F0 (Prototipe & Baseline), F2 (Dunia Bersama), & F4 (Google OIDC + RBAC) — Commit `bd0fd04`:**
   - **F0:** Prototipe Rig v2 1,70 m, pengukuran tinggi dudukan GLB nyata, baseline FPV (34–625 draw calls di mode Hemat — jauh lebih ringan dari isometrik), dan keputusan seragam agen **Navy Tech** (paling terbaca di kamera isometrik dibanding Midnight Blue / Corporate Classic).
   - **F2 (`@office/world`):** Seluruh logika simulasi (`sim.ts`), tata letak (`layout.ts`), navigasi (`navigation.ts`), titik rutinitas (`spots.ts`), dialog (`dialogues.ts`), dan protokol kabel (`wire.ts`) dipisahkan murni dari Three.js ke paket `packages/world`. Server menjalankan `WorldDirector` (20 Hz) dan menyiarkan snapshot delta 10 Hz lewat `/ws/world` (< 2 KB/dtk, interpolasi 200 ms di `NetWorldFeed`, selisih antar-tab 0 cm / 1 ms). Ucapan agen asli & topik rapat CEO disaring (*redacted*) di server untuk publik & tamu Google.
   - **F4 (Google OIDC & RBAC):** Implementasi `google-oidc.ts` (PKCE S256 + state + nonce + verifikasi RS256 JWKS Google tanpa dependensi tambahan), tabel `users` SQLite, cookie HMAC `v2.<userId>.<exp>.<sig>` HttpOnly + SameSite=Strict, pembacaan peran real-time dari DB di tiap request (`ceo`, `viewer`, `employee`, `guest`, publik), panel **Pengguna** khusus CEO, plus dukungan hosting mandiri `static-ui.ts` (`OFFICE_SERVE_UI=1`, `OFFICE_TRUST_PROXY=1`). *(Hosting publik & login Google sempat ditunda sementara oleh CEO menunggu server permanen).*
2. **F1 — Avatar Rig v2 1,70 m & Kalibrasi 50 Kursi — Commit `d93c9dd`** *(commit mandiri pertama oleh CEO)*:
   - 10 agen di-upgrade ke Rig v2 (`src/stage/avatar/`): 1 `SkinnedMesh` per agen (19 tulang, ~1.876 segitiga, 1 material bersama), draw call avatar di ruang kerja turun dari **81 → 17**.
   - IK 2 tulang untuk siku & lutut, langkah kaki menapak lantai, batas putar badan 7 rad/dtk, `lookAt.ts` (menoleh ke pembicara/TV 36–70°, melirik meja tetangga secara deterministik), seragam **Navy Tech** + kartu ID warna agen, skema `AvatarConfig` di `@office/shared`.
   - **50/50 dudukan terkalibrasi** dari raycast GLB (41 kursi 0,450 m, eksekutif Raka 0,473 m, rapat 0,455 m, stool 0,734 m, sofa 0,440 m + offset pinggul). `?rig=v1` tetap tersedia sebagai pembanding.
3. **F3 — Mata Agen / EyeCam FPV Spectator — Commit `d532d07`:**
   - `src/stage/camera/eyeCam.ts` & `EyePanel.tsx`: dropdown **"Mata Agen: pilih…"**, tombol Inspector **"Lihat dari mata"**, atau klik ganda agen.
   - Transisi redup 0,2 dtk + luncur 0,8 dtk ke soket mata (FOV 70°, near 0,05, far 60 m, kepala agen sendiri disembunyikan via `setFirstPerson`).
   - Peredaman diterapkan pada **offset mata terhadap akar avatar** (menghilangkan lag 26 cm saat berjalan), batas laju putar ≤ 12 rad/dtk (≤ 25°/frame di 30 FPS), tanpa roll, lirik ±60°/±35° (kembali setelah 1,5 dtk), head-bob ±2 cm opsional (mati otomatis jika `prefers-reduced-motion`).
   - Garis pandang bubble memakai `WallFader.occluders()` (≤ 12 m), beacon ≤ 3,5 m disembunyikan.
   - **Revisi kaki stool (K15):** Kedua telapak kaki dipindah ke 2 kaki depan stool (karena kaki ke lantai pasti menembus piringan dudukan) dan telapak kursi sofa 2 ikut digeser; 50/50 kursi lolos `seatCheck()` termasuk cek tembus paha/betis.
4. **Rebranding Resmi ke Office Agents 3D — Commit `26700fe`:**
   - 33 file diperbarui: judul README & dokumentasi menjadi **Office Agents 3D**, gelar Gita diubah dari *Game Dev 2.5D* → **Game Dev 3D**, prompt agen & skill disesuaikan ke Three.js 3D, dialog & agenda Workshop disesuaikan. Arsip `docs/plans/` sengaja dipertahankan sebagai sejarah. Lulus 107/107 tes.
5. **F5 — Avatar Studio & F6 Awal (Grid Tabrakan + Tabrakan 2 Arah) — Commit `61fea23`:**
   - **F5 (Avatar Studio):** HUD **Avatar Saya** untuk semua sesi login (disembunyikan di demo statis); `studioPreview.ts` memakai ulang 1 kanvas `WebGLRenderer`, palet, material, dan Rig v2 yang sama (pose berdiri, jalan di tempat, duduk mengetik); simpan profil via `GET/PUT /api/me/avatar` (maks 2 KB) ke tabel SQLite `avatar_profiles` (token viewer di `localStorage`); editor **Tampilan agen** (`PUT /api/avatar/agents`) + impor/ekspor JSON khusus CEO; uji Vitest 16.128 kombinasi bentuk + uji Chromium responsif 360 px.
   - **F6 (Penjelajah & Grid Tabrakan Lantai 1):** Spawn dari profil F5 di karpet Lobi, kamera **TPV ↔ FPV** (tombol `V`), kontrol desktop (`WASD`, `Shift`, Pointer Lock & seret). Grid tabrakan **760 × 368 sel (resolusi 5 cm)** memanggang segitiga tiap ruangan pada tinggi 0,10–1,80 m; jari-jari pemain 25 cm; dinding kaca menahan pemain; sensor pintu gerbang terbuka ≥ 60%; lengan kamera TPV memendek otomatis di dekat dinding; overlay `__officeStageDebug.collision(true)`.
   - **Tabrakan Dua Arah Pengunjung ↔ Agen:** Posisi penjelajah dikirim lewat koneksi dunia terautentikasi ke `WorldDirector` (ditolak untuk anonim, kedaluwarsa 2 dtk); `WorldSim` menghentikan agen di batas lingkaran pemain. Uji 30/30 rute (15 zona publik × FPV/TPV) lulus tanpa satu pun jarak < 50 cm (18.226 frame WebGL & 13.827 tick server).
6. **Perbaikan Deadlock Pintu Ruang Kerja — Commit `80f262a`:**
   - Ditemukan & diperbaiki akar penyebab timeout FPV saat diuji berturut-turut setelah TPV di server yang sama tanpa restart: agen `walk_in_from_lobby` di Jalan Utama sebelumnya bergeser menyamping mendekati pemain dari selatan.
   - `WorldSim` kini menggeser agen di Jalan Utama menjauh dulu dari pengunjung sebelum menuju titik tunggu bukaan pintu. Uji 3 agen rapat (Bima, Sari, Satria) di pintu timur & barat lulus tanpa memutar (jarak antarpusat selalu ≥ 50 cm).
7. **F6 Lengkap — Pintu Ruang Khusus, Interaksi Tombol E, & Kontrol Sentuh — Commit `bad9a2e`:**
   - **Pintu & Pembaca Kartu Ruang Khusus:** Boardroom & Studio memakai pintu kaca sensor, Server/IT memakai pintu baja ayun. Pembaca kartu memberi LED merah/hijau, pesan *"Ruang ini khusus karyawan"*, dan toggle **Suara pembaca kartu**. Grid tetap menahan `viewer` meski pintu terbuka untuk agen (pengunjung di dalam tetap bisa keluar saat rapat/ON AIR mulai). Uji `viewer` vs `ceo` lolos di Manajer, Server/IT, Boardroom (rapat), dan Studio (ON AIR).
   - **Interaksi Tombol `E` (jarak 1,2 m):**
     - Duduk/berdiri di 7 zona kursi bersama (berbagi okupansi `WorldSim` dengan agen; lepas otomatis saat disconnect; TPV otomatis pindah sudut dari lorong bila terhalang sandaran).
     - Antrean kopi FIFO Pantry bersama agen (animasi menyeduh 2 tangan + memegang cangkir).
     - Fokus baca 5 layar (Info Wall, TV KPI, layar Boardroom, kios Lobi, totem Access Hub).
     - Menyapa agen (agen menoleh dan membalas sapaan template).
   - **Kontrol Sentuh Mobile:** Joystick kiri (arah relatif kamera), usap kanan untuk menoleh, tombol `E` & `V`, serta opsi **Ketuk lantai** (*tap-to-walk*, default mati, memakai graf navigasi + grid tabrakan, berhenti bila tertahan > 2,5 dtk). Lulus uji Chromium WebGL emulasi HP `390 × 844 px` di FPV & TPV.

---

### Fase 5 — Migrasi ke Arch Linux, Evaluasi Skill, & Audit VM Azure

1. **Migrasi ke Arch Linux (`/home/kai/projek/office`):**
   - Repo dikloning ke `/home/kai/projek/office`, path dokumentasi di `CLAUDE.md` diperbarui dari `P:\gemini-lab\office` ke `/home/kai/projek/office`.
   - Dipastikan tidak ada file `.vscode/settings.json` / `*.code-workspace` lama peninggalan Windows di dalam repo.
2. **Pemetaan Skill Agent untuk Proyek Ini:**
   - Paket inti yang direkomendasikan untuk Codex/GPT: `frontend-ui-engineering`, `vercel-react-best-practices`, `test-driven-development`, `verification-before-completion`, `browser-testing-with-devtools`, `performance-optimization`, ditambah `memory-leak-debugging`, `gemini-api-dev`, dan `security-and-hardening`.
3. **Audit Kelayakan Deploy di VM Azure (`muhayara-vm`):**
   - **Spesifikasi VM:** Microsoft Azure for Students (`Indonesia Central` / Jakarta), `Standard_B2ats_v2` — 2 vCPU (`x86_64`), **1 GiB RAM + 4 GB Swap**, 28 GB Premium SSD, Ubuntu 24.04.5 LTS, Node.js 22 LTS sudah terpasang, SSH `ssh muhayara-vm` (`70.153.144.8`).
   - **Kondisi Memori Real-Time (`free -h` & `ps aux`):**
     - Total: 887 MiB | `used`: **309 MiB** | `buff/cache`: 538 MiB | **`available`: 577 MiB** | Swap terpakai hanya 37 MiB / 4,0 GiB.
     - `wa-bot.service` di `/opt/wa-bot` sangat irit: hanya **144 MB RAM** & **0,1% CPU**.
   - **Kesimpulan:** **Sangat kuat** menjalankan `office-agents.service` berdampingan dengan `wa-bot.service`, dengan 3 aturan deploy:
     1. Build `workspace/office-next/dist` di PC Arch Linux lalu kirim ke `/opt/office-agents/workspace/office-next/dist` (jangan `vite build` di dalam VM 1 GiB).
     2. Batasi `systemd` service: `MemoryMax=384M` (atau `450M`) dan `Environment=NODE_OPTIONS=--max-old-space-size=256`.
     3. Buka port `80` & `443` di Azure Networking + pasang **Caddy** sebagai reverse proxy HTTPS/WebSocket ke `127.0.0.1:7420` (plus daftarkan redirect URI HTTPS di Google Cloud Console).

---

### Fase 6 — Integrasi Google Gemini API Free Tier (Multi-Key Pool + Fallback Bertingkat) *(Belum Di-commit)*

1. **Setup 4 API Key & Diagnosa Nyata:**
   - CEO menambahkan 4 Gemini API Key Free Tier di `.env` dalam satu variabel dipisah koma tanpa spasi: `GOOGLE_API_KEYS=key1,key2,key3,key4`.
   - Dilakukan tes langsung terhadap keempat key via Node 22 `fetch` ke `generativelanguage.googleapis.com/v1beta`:
     - **Temuan 1 (Akar masalah error sebelumnya):** Key generasi baru (`AQ.Ab8...`, yaitu Key #1, #2, #4) mengembalikan **`HTTP 404`** untuk model lama `gemini-2.5-*` dan `gemini-2.0-*` (*no longer available to new users*). Hanya Key #3 (`AIzaSy...`) yang masih bisa memanggil `gemini-2.5-flash`.
     - **Temuan 2:** Model tingkat tinggi (`gemini-3.8-flash`, `gemini-3.7-flash`, `gemini-flash-latest`) pada saat pengujian sedang mengalami **`HTTP 503`** (*experiencing high demand*).
     - **Temuan 3:** **`gemini-3.5-flash-lite`** (1,1–2,3 detik) dan **`gemini-flash-lite-latest`** lulus **`[OK]` di 4 dari 4 key**.
2. **Implementasi Driver Gemini Baru (Nol Dependensi Tambahan):**
   - `apps/server/src/drivers/gemini-pool.ts`:
     - `loadGeminiKeysFromEnv()` membaca `GOOGLE_API_KEYS` (sekaligus alias `GEMINI_API_KEYS`, `GOOGLE_API_KEY`, `GOOGLE_API_KEY_1..9`, tanpa duplikat).
     - `loadGeminiModelsFromEnv()` membaca `GEMINI_MODELS` atau memakai urutan default tertinggi → turun satu tingkat per langkah:
       `gemini-3.8-flash` → `gemini-3.7-flash` → `gemini-3.6-flash` → `gemini-3.5-flash` → `gemini-3.5-flash-lite` → `gemini-flash-lite-latest`.
     - `GeminiKeyPool`: rotasi *round-robin* antar key; `429` memicu cooldown key (60 dtk / `Retry-After`) lalu langsung pindah key di model yang sama; `503`/`5xx` memicu cooldown model (45 dtk) lalu langsung turun satu tingkat ke model berikutnya; `404` menandai pasangan `(key, model)` tak tersedia (10 mnt); `401/403` cooldown key (5 mnt).
   - `apps/server/src/drivers/gemini-driver.ts`:
     - Native Gemini REST API (`/v1beta/models/{model}:generateContent` dengan header `x-goog-api-key`).
     - Konversi otomatis `TOOL_DEFINITIONS` ke `functionDeclarations` (`sanitizeSchemaForGemini`).
     - Mendukung *native function calling* multi-langkah sambil **mempertahankan `rawModelParts` termasuk `thoughtSignature`** pada Gemini 3.x, plus fallback JSON envelope & 1× repair.
     - Menyensor seluruh API key (`AQ.Ab8...EOCw`) di pesan error dan mempertahankan `lastError` HTTP asli agar tidak tertimpa pesan cooldown generik.
   - `apps/server/src/index.ts`: otomatis memilih `GeminiDriver` bila `GOOGLE_API_KEYS` terisi (kecuali `OFFICE_DRIVER=mock` atau `api`), dan mencetak log status jumlah key & rantai model saat startup.
   - `office.config.json`: seluruh 10 agen diperbarui dari `ag/...` ke `gemini-3.8-flash` dengan rantai fallback bertingkat.
   - `.env.example` & `CLAUDE.md`: diperbarui sesuai driver Gemini baru & angka tes terbaru.
   - `apps/server/src/drivers/gemini-driver.test.ts`: 8 unit test baru (loader env, rotasi & cooldown `429`/`404`, demosi `503`, sanitasi skema, `thoughtSignature`, dan proteksi kebocoran API key).
3. **Hasil Verifikasi Lengkap:**
   - `npm run typecheck`: **PASS** di seluruh 5 workspace (`@office/shared`, `@office/world`, `@office/server`, `@office/web`, `workspace/office-next`).
   - `npm test`: **131 / 131 PASS** (`@office/world` 13 + `@office/server` 94 termasuk `scanner.test.ts` + `workspace/office-next` 24).

---

## 3. Daftar Commit Penting (Urutan Kronologis)

| Commit | Ringkasan |
| :--- | :--- |
| `e641c5f` | Tahap 1 Lantai 1: Jalan Utama bus 38 m, Meeting Foyer, Boardroom 10p |
| `8ed6333` | Tahap 2 Lantai 1: Manager Office, Pantry Café, & aset 3D |
| `73166ff` .. `ccd2523` | Tahap 3 Lantai 1: Lobby, Lounge, Server/IT, 8 GLB + 3 prompt tambahan |
| `c337d4a` .. `a088150` | Tahap 4 Lantai 1: Collab Commons, Digital Garden, prompt 3D & rencana Tahap 5 |
| `cab99d1` | Tahap 5 Lantai 1: Workshop, InfoWall, Collab Pods, 14 GLB Tahap 3–5 & rencana Tahap 6 |
| `f53bc44` | Tahap 6 Lantai 1: Studio, Focus Pods, Access Hub, 7 GLB — **Lantai 1 16/16 selesai** |
| `5eb9451` | Optimasi performa 3D: Grafis Hemat/Tinggi, Meshopt/WebP (33 → 7,9 MB), draw calls 11,7k → 1,3k |
| `bd0fd04` | Fondasi F0, F2 (`@office/world` + `/ws/world`), dan F4 (Google OIDC + RBAC) |
| `d93c9dd` | F1: Avatar Rig v2 1,70 m, seragam Navy Tech, kalibrasi 50 kursi |
| `d532d07` | F3: Mata Agen (`EyeCam` FPV spectator) |
| `26700fe` | Rebranding proyek ke **Office Agents 3D** & Gita menjadi **Game Dev 3D** |
| `61fea23` | F5 Avatar Studio + F6 Penjelajah FPV/TPV Lantai 1 & tabrakan dua arah |
| `80f262a` | Fix deadlock agen & pemain di pintu Ruang Kerja (TPV → FPV tanpa restart server) |
| `bad9a2e` | F6 lengkap: pintu & pembaca kartu ruang khusus, interaksi tombol `E`, kontrol sentuh mobile |
| *(Working tree — belum di-commit)* | **Driver Gemini API Free Tier** (`GeminiDriver`, `GeminiKeyPool`, 8 unit test, `office.config.json`, `.env.example`, `CLAUDE.md`, dan dokumen ini) |

---

## 4. Status Kerja Saat Ini & Langkah Berikutnya

### Yang Belum Di-commit di Working Tree (`/home/kai/projek/office`)
- `apps/server/src/drivers/gemini-pool.ts` *(baru)*
- `apps/server/src/drivers/gemini-driver.ts` *(baru)*
- `apps/server/src/drivers/gemini-driver.test.ts` *(baru)*
- `apps/server/src/index.ts` *(diubah)*
- `office.config.json` *(diubah)*
- `.env.example` *(diubah)*
- `CLAUDE.md` *(diubah)*
- `docs/riwayat-lengkap-sesi-pengembangan.md` *(dokumen ini)*

### Antrean Langkah Berikutnya (Siap Dikerjakan di Chat Baru Workspace Arch Linux)
1. **Uji Live `GeminiDriver` Lokal:** Jalankan `npm run dev:server` + `npm run dev:next`, pastikan log menampilkan 4 key Gemini API dan coba kirim perintah CEO ke Raka untuk memverifikasi alur nyata Gemini (termasuk fallback otomatis jika `gemini-3.8-flash` kena `503`).
2. **Commit & Push Driver Gemini:** Commit perubahan di working tree ke `main` (tanpa embel-embel agen).
3. **Deploy Live ke VM Azure (`muhayara-vm` / `70.153.144.8`):**
   - Clone ke `/opt/office-agents`, kirim `.env` (berisi `GOOGLE_API_KEYS`, `OFFICE_TOKEN`, `GOOGLE_CLIENT_ID/SECRET`, `OFFICE_SERVE_UI=1`, `OFFICE_TRUST_PROXY=1`, `OFFICE_COOKIE_SECURE=1`, `OFFICE_ALLOWED_HOSTS`, `OFFICE_ALLOWED_ORIGINS`).
   - Build `workspace/office-next/dist` di Arch Linux lalu unggah ke `/opt/office-agents/workspace/office-next/dist`.
   - Buat `office-agents.service` (`MemoryMax=384M`, `NODE_OPTIONS=--max-old-space-size=256`).
   - Buka port `80` & `443` di Azure Networking + pasang Caddy HTTPS untuk domain live & daftarkan Google OAuth redirect URI.
4. **Pengembangan Fitur Lanjutan:**
   - Audio suasana/langkah F6/F7 (saat ini sudah ada suara pembaca kartu).
   - Obrolan langsung tamu login → agen memakai `GeminiDriver` (dengan rate-limit per pengguna agar kuota aman).
   - Polesan kecil Lantai 1 (`Office_Meeting_Table_Round.glb` & `Office_Foyer_Refreshment_Console.glb` sudah ada di `public/models/`).
   - Perencanaan & pembangunan **Lantai 2**.
