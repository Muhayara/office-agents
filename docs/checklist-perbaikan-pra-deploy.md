# Checklist Perbaikan Pra-Deploy VM Azure (`muhayara-vm`)

> **Dibuat:** 11 Desember 2026  
> **Tujuan:** Daftar terstruktur semua perbaikan kode dan prasyarat operasional sebelum deploy **Office Agents 3D** ke VM Azure `muhayara-vm` (`70.153.144.8`, RAM 1 GiB + 4 GB swap, Ubuntu 24.04, Caddy HTTPS).

---

## A. Perbaikan Kode Prioritas Tinggi

- [x] **1. Perbaiki `scheduler.checkGatewayHealth()` agar sadar driver (`GeminiDriver` / `MockDriver` / `ApiDriver`)**
  - **Masalah:** [scheduler.ts](../apps/server/src/core/scheduler.ts) selalu melakukan `fetch` ke `http://127.0.0.1:20128/v1/models` (9router) tiap 20 detik meskipun `GeminiDriver` atau `MockDriver` aktif. Di VM Azure tanpa 9router, status gateway di `/health` dan `StateSnapshot` akan permanen `offline`.
  - **Solusi:** Tambahkan metode opsional `checkHealth?(): Promise<GatewayHealth>` di `AgentDriver` ([types.ts](../apps/server/src/drivers/types.ts)); delegasikan `OfficeScheduler.checkGatewayHealth()` ke driver bila tersedia; implementasikan di `GeminiDriver` (baca status `GeminiKeyPool` tanpa membakar kuota) dan `MockDriver`. *(Selesai & terverifikasi: `npm run typecheck` + 132/132 tes lulus).*

- [x] **2. Tambahkan per-request timeout di `GeminiDriver.callSingle()`**
  - **Masalah:** [gemini-driver.ts](../apps/server/src/drivers/gemini-driver.ts) hanya meneruskan `signal` giliran penuh (`turnTimeoutMs = 180 dtk`). Jika model utama (`gemini-3.8-flash`) menggantung saat *high demand*, seluruh turn bisa hang tanpa sempat fallback ke tingkat model di bawahnya.
  - **Solusi:** Gabungkan `AbortSignal.any([signal, AbortSignal.timeout(35_000)])` untuk setiap percobaan `fetch` + baca body agar koneksi macet mengembalikan status `504` dan cepat memicu fallback model. *(Selesai & terverifikasi dengan unit test timeout).*

- [x] **3. Tambahkan graceful shutdown (`SIGTERM` / `SIGINT`) di entrypoint server**
  - **Masalah:** [index.ts](../apps/server/src/index.ts) belum menangkap `SIGTERM`/`SIGINT`, sehingga `systemctl restart office-agents` mematikan proses tanpa `scheduler.stop()`, `world.stop()`, `server.close()`, maupun `db.close()` (SQLite WAL checkpoint).
  - **Solusi:** Daftarkan handler shutdown bersih untuk HTTP server, MCP server, `/ws`, `WorldDirector`, `OfficeScheduler`, dan `OfficeDb` (plus guard timeout 5 dtk). *(Selesai & terverifikasi lewat uji live `SIGTERM` -> exit code `0`).*

- [x] **4. Override env untuk `git.autoPush` di server produksi**
  - **Masalah:** [office.config.json](../office.config.json) menyetel `"autoPush": true`. Di VM produksi (`/opt/office-agents`), agen yang menyelesaikan tugas bisa memicu `git commit`/`git push` pada direktori deploy.
  - **Solusi:** Dukung env `OFFICE_GIT_AUTOPUSH=0` dan `OFFICE_GIT_AUTOCOMMIT=0` lewat `resolveGitConfigFromEnv()` di [git-service.ts](../apps/server/src/git/git-service.ts) + dokumentasi di [.env.example](../.env.example). *(Selesai & terverifikasi dengan unit test + uji live).*

---

## B. Peningkatan Keamanan & Stabilitas

- [x] **5. Tambah deteksi prefix Gemini API key baru (`AQ.Ab8...`) di security scanner**
  - **Masalah:** [scanner.ts](../apps/server/src/security/scanner.ts) baru mendeteksi pola `AIza...`, belum pola key Google generasi baru `AQ.Ab8...`.
  - **Solusi:** Tambahkan rule `secret-google-aq-api-key` (`/\bAQ\.Ab8[0-9A-Za-z_-]{30,}/`) beserta unit test di [scanner.test.ts](../apps/server/src/security/scanner.test.ts). *(Selesai & real-repo scan tetap lulus).*

- [x] **6. Guard `functionResponse.id` di `GeminiDriver`**
  - **Masalah:** [gemini-driver.ts](../apps/server/src/drivers/gemini-driver.ts) selalu mengirim `functionResponse.id` memakai ID buatan (`call_0`) bila `functionCall.id` tidak dikembalikan model.
  - **Solusi:** Jadikan `id` opsional dan hanya sertakan properti `id` pada `functionResponse` bila `functionCall.id` memang ada dari respons Gemini. *(Selesai & terverifikasi dengan unit test).*

---

## C. Checklist Operasional Saat Deploy ke VM Azure

- [ ] Rebuild frontend produksi terbaru di Arch Linux (`npm run build:next`) — folder `workspace/office-next/dist` saat ini masih build lama 19 November (sebelum F5/F6).
- [ ] Pasang dependensi di VM dengan `npm ci` (jangan `--omit=dev` karena runtime membutuhkan `tsx`).
- [ ] Jalankan service `systemd` langsung lewat `/usr/bin/node /opt/office-agents/node_modules/.bin/tsx /opt/office-agents/apps/server/src/index.ts` (hemat ~97 MB RAM dibanding lewat wrapper `npm`) dengan `MemoryMax=384M` dan `NODE_OPTIONS=--max-old-space-size=256`.
- [ ] Lengkapi `.env` VM: `OFFICE_TOKEN` (≥ 24 char), `OFFICE_SERVE_UI=1`, `OFFICE_TRUST_PROXY=1`, `OFFICE_COOKIE_SECURE=1`, `OFFICE_ALLOWED_HOSTS`, `OFFICE_ALLOWED_ORIGINS`, `OFFICE_GIT_AUTOPUSH=0`, `GOOGLE_API_KEYS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, dan `GOOGLE_REDIRECT_URI` (terdaftar di Google Cloud Console).
- [ ] Buka port `80` & `443` di Azure Networking dan pasang Caddy reverse proxy HTTPS/WebSocket ke `127.0.0.1:7420` (port MCP `7421` tetap internal `127.0.0.1`).
