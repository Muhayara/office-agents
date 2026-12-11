import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseOfficeConfig } from '@office/shared';
import { OfficeDb } from './db';
import { OfficeCore } from './core/office-core';
import { resolveGitConfigFromEnv } from './git/git-service';
import { ApiDriver } from './drivers/api-driver';
import { GeminiDriver } from './drivers/gemini-driver';
import {
  GeminiKeyPool,
  loadGeminiKeysFromEnv,
  loadGeminiModelsFromEnv,
} from './drivers/gemini-pool';
import { MockDriver } from './drivers/mock-driver';
import { OfficeScheduler } from './core/scheduler';
import { startMcpHttpServer } from './mcp-server';
import { createOfficeHttpServer } from './http-server';
import { AuthSetupError, loadAuthConfig } from './security/auth';
import { GoogleOidc, OidcError, loadGoogleConfig } from './security/google-oidc';
import { OfficeUsers } from './users';
import { WorldDirector } from './world/world-director';
import { setTrustProxy } from './http-util';
import { createStaticUi } from './static-ui';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../../..');

function loadEnvFile(envPath: string): void {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(ROOT_DIR, '.env'));

const configPath = path.join(ROOT_DIR, 'office.config.json');
const rawConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const baseConfig = parseOfficeConfig(rawConfig);
const { gitConfig, autoCommit } = resolveGitConfigFromEnv(baseConfig.git, process.env);
const config = { ...baseConfig, git: gitConfig };

const port = Number(process.env.OFFICE_PORT ?? 7420);
const mcpPort = Number(process.env.OFFICE_MCP_PORT ?? 7421);
const bindHost = process.env.OFFICE_BIND_HOST ?? '127.0.0.1';

let auth;
try {
  auth = loadAuthConfig({ rootDir: ROOT_DIR, ports: [5173, 5174, port] });
} catch (err) {
  if (err instanceof AuthSetupError) {
    console.error(`[Office Server] Konfigurasi token tidak aman: ${err.message}`);
    process.exit(1);
  }
  throw err;
}

const dbPath = path.join(ROOT_DIR, 'data', 'office.db');
const workspaceDir = path.join(ROOT_DIR, 'workspace');

const db = new OfficeDb(dbPath);
const core = new OfficeCore({ config, db, workspaceDir, autoCommit });
const users = new OfficeUsers(db);

let google: GoogleOidc | null = null;
try {
  const gcfg = loadGoogleConfig(process.env);
  google = gcfg ? new GoogleOidc(gcfg) : null;
} catch (err) {
  if (err instanceof OidcError) console.error(`[Office Server] Login Google dimatikan: ${err.message}`);
  else throw err;
}

const requestedDriver = (process.env.OFFICE_DRIVER ?? '').trim().toLowerCase();
const geminiKeys = loadGeminiKeysFromEnv(process.env);
const geminiModels = loadGeminiModelsFromEnv(process.env);
const useMock = requestedDriver === 'mock';
const useGemini =
  !useMock &&
  (requestedDriver === 'gemini' || (requestedDriver !== 'api' && geminiKeys.length > 0));

const driver = useMock
  ? new MockDriver(core)
  : useGemini
    ? new GeminiDriver(core, new GeminiKeyPool({ keys: geminiKeys, models: geminiModels }))
    : new ApiDriver(core);
const scheduler = new OfficeScheduler(core, driver);

// Hosting publik (Tailscale Funnel): proxy lokal tepercaya + UI hasil build dari port yang sama.
setTrustProxy(process.env.OFFICE_TRUST_PROXY === '1');
const staticUi = process.env.OFFICE_SERVE_UI === '1'
  ? createStaticUi(path.join(ROOT_DIR, 'workspace', 'office-next', 'dist'))
  : null;
if (process.env.OFFICE_SERVE_UI === '1' && !staticUi) {
  console.error('[Office Server] OFFICE_SERVE_UI=1 tetapi workspace/office-next/dist belum ada. Jalankan npm run build:next dulu.');
}

// F2: sutradara dunia bersama (semua penonton melihat agen yang sama, kanal publik /ws/world).
const world = new WorldDirector(core);
world.start();

const { server, wss, broadcast } = createOfficeHttpServer({
  core, scheduler, auth, workspaceDir, users, google,
  upgrades: { '/ws/world': world.handleUpgrade },
  staticUi,
});
core.onEvent((event) => broadcast(event));

server.listen(port, bindHost, () => {
  console.log(`[Office Server] HTTP + WS listening on http://${bindHost}:${port}`);
  console.log(
    auth.tokenSource === 'env'
      ? '[Office Server] Token CEO: dari OFFICE_TOKEN di .env'
      : `[Office Server] Token CEO: tersimpan di ${path.relative(ROOT_DIR, auth.tokenFile ?? '')} (salin isinya untuk login)`,
  );
  if (staticUi) console.log(`[Office Server] UI kantor 3D dilayani di http://${bindHost}:${port}/ (hasil build)`);
  console.log(google
    ? `[Office Server] Login Google aktif (redirect ${(google.cfg.redirectUris ?? [google.cfg.redirectUri]).join(', ')})`
    : '[Office Server] Login Google nonaktif (isi GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET di .env)');
  console.log(
    useMock
      ? '[Office Server] Driver AI: MockDriver (tanpa panggilan LLM)'
      : useGemini
        ? `[Office Server] Driver AI: Gemini API (${geminiKeys.length} key, rantai: ${geminiModels.join(' -> ')})`
        : `[Office Server] Driver AI: Gateway OpenAI-compatible (${config.gateway.baseUrl})`,
  );
  if (!autoCommit) {
    console.log('[Office Server] Git auto-commit & auto-push dinonaktifkan (OFFICE_GIT_AUTOCOMMIT=0)');
  } else if (!config.git.autoPush) {
    console.log('[Office Server] Git auto-push dinonaktifkan (commit lokal saja)');
  }
  if (auth.viewerToken) {
    console.log('[Office Server] Token pengunjung (view-only) aktif dari OFFICE_VIEWER_TOKEN');
  }
});

const mcpServer = startMcpHttpServer({ core, auth, port: mcpPort, host: bindHost });
console.log(`[Office MCP] Streamable HTTP listening on http://${bindHost}:${mcpPort}/mcp (wajib Bearer token)`);

scheduler.start(1500);

function closeHttpServer(srv: { close: (cb?: () => void) => void; closeIdleConnections?: () => void }): Promise<void> {
  return new Promise((resolve) => {
    srv.close(() => resolve());
    srv.closeIdleConnections?.();
  });
}

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Office Server] Menerima ${signal}, menutup layanan dengan rapi...`);

  const forceExit = setTimeout(() => {
    console.error('[Office Server] Batas waktu penutupan terlampaui, memaksa keluar.');
    process.exit(1);
  }, 5_000);
  forceExit.unref?.();

  try {
    scheduler.stop();
    world.stop();
    for (const client of wss.clients) client.terminate();
    wss.close();
    await Promise.all([closeHttpServer(server), closeHttpServer(mcpServer)]);
    db.close();
    clearTimeout(forceExit);
    process.exit(0);
  } catch (err) {
    console.error('[Office Server] Gagal menutup layanan secara bersih:', err);
    process.exit(1);
  }
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
