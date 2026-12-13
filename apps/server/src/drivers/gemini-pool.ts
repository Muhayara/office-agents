/**
 * Pool multi-key & rantai fallback model untuk Google Gemini API (Free Tier).
 *
 * - Mendukung `GOOGLE_API_KEYS` (dipisah koma) dan alias `GEMINI_API_KEYS` / `GOOGLE_API_KEY*`.
 * - Rotasi round-robin antar key; key yang terkena 429 masuk cooldown (default 60 dtk).
 * - Model dicoba dari tingkat tertinggi ke satu tingkat di bawahnya; model yang terkena
 *   503 (high demand) masuk cooldown singkat agar agen langsung beralih ke tingkat berikutnya.
 * - Pasangan (key, model) yang mengembalikan 404 (model lama tidak tersedia untuk key baru)
 *   ditandai tidak tersedia agar tidak dicoba ulang terus-menerus.
 */

export const DEFAULT_GEMINI_MODELS: readonly string[] = [
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
];

export interface GeminiKeyPoolOptions {
  keys: readonly string[];
  models?: readonly string[];
  rateLimitCooldownMs?: number;
  authCooldownMs?: number;
  highDemandCooldownMs?: number;
  notFoundCooldownMs?: number;
  now?: () => number;
}

export interface PickedKey {
  index: number;
  key: string;
  masked: string;
}

function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  return raw.trim().replace(/^["']|["']$/g, '').trim();
}

export function maskApiKey(key: string): string {
  const k = key.trim();
  if (k.length <= 10) return '***';
  return `${k.slice(0, 6)}...${k.slice(-4)}`;
}

/**
 * Membaca daftar Gemini API key dari env (urutan prioritas, tanpa duplikat).
 */
export function loadGeminiKeysFromEnv(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const seen = new Set<string>();
  const keys: string[] = [];

  const addMany = (raw: string | undefined): void => {
    const cleaned = cleanEnvValue(raw);
    if (!cleaned) return;
    for (const part of cleaned.split(',')) {
      const k = cleanEnvValue(part);
      if (k && !seen.has(k)) {
        seen.add(k);
        keys.push(k);
      }
    }
  };

  addMany(env.GOOGLE_API_KEYS);
  addMany(env.GEMINI_API_KEYS);
  addMany(env.GOOGLE_API_KEY);
  addMany(env.GEMINI_API_KEY);

  for (let i = 1; i <= 9; i += 1) {
    addMany(env[`GOOGLE_API_KEY_${i}`]);
    addMany(env[`GOOGLE_API_KEY${i}`]);
    addMany(env[`GEMINI_API_KEY_${i}`]);
    addMany(env[`GEMINI_API_KEY${i}`]);
  }

  return keys;
}

/**
 * Membaca urutan model dari `GEMINI_MODELS` (dipisah koma), atau memakai rantai bawaan
 * dari model tertinggi turun satu tingkat per langkah.
 */
export function loadGeminiModelsFromEnv(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const raw = cleanEnvValue(env.GEMINI_MODELS);
  if (!raw) return [...DEFAULT_GEMINI_MODELS];
  const parsed = raw
    .split(',')
    .map((s) => cleanEnvValue(s).replace(/^models\//, ''))
    .filter(Boolean);
  return parsed.length > 0 ? Array.from(new Set(parsed)) : [...DEFAULT_GEMINI_MODELS];
}

export function parseRetryAfterMs(headerValue: string | null, fallbackMs: number): number {
  if (!headerValue) return fallbackMs;
  const secs = Number(headerValue.trim());
  if (Number.isFinite(secs) && secs > 0) {
    return Math.min(Math.max(Math.ceil(secs * 1000), 1_000), 120_000);
  }
  const ts = Date.parse(headerValue);
  if (Number.isFinite(ts)) {
    const diff = ts - Date.now();
    if (diff > 0) return Math.min(diff, 120_000);
  }
  return fallbackMs;
}

export class GeminiKeyPool {
  private readonly keys: string[];
  private readonly models: string[];
  private readonly rateLimitCooldownMs: number;
  private readonly authCooldownMs: number;
  private readonly highDemandCooldownMs: number;
  private readonly notFoundCooldownMs: number;
  private readonly nowFn: () => number;

  private cursor = 0;
  private readonly keyCooldownUntil = new Map<number, number>();
  private readonly modelCooldownUntil = new Map<string, number>();
  private readonly pairUnavailableUntil = new Map<string, number>();

  constructor(options: GeminiKeyPoolOptions) {
    this.keys = options.keys.map((k) => k.trim()).filter(Boolean);
    const modelList = (options.models && options.models.length > 0
      ? options.models
      : DEFAULT_GEMINI_MODELS
    )
      .map((m) => m.trim().replace(/^models\//, ''))
      .filter(Boolean);
    this.models = Array.from(new Set(modelList));
    this.rateLimitCooldownMs = options.rateLimitCooldownMs ?? 60_000;
    this.authCooldownMs = options.authCooldownMs ?? 300_000;
    this.highDemandCooldownMs = options.highDemandCooldownMs ?? 45_000;
    this.notFoundCooldownMs = options.notFoundCooldownMs ?? 600_000;
    this.nowFn = options.now ?? (() => Date.now());
  }

  public get keyCount(): number {
    return this.keys.length;
  }

  public get modelChain(): readonly string[] {
    return this.models;
  }

  /**
   * Mengembalikan urutan model untuk dicoba: model yang sedang sehat didahulukan
   * sesuai urutan tertinggi → terendah, diikuti model yang sedang cooldown 503
   * sebagai upaya terakhir.
   */
  public orderedModels(preferred?: readonly string[]): string[] {
    const now = this.nowFn();
    const base: string[] = [];
    const seen = new Set<string>();

    if (preferred) {
      for (const raw of preferred) {
        const clean = raw.trim().replace(/^models\//, '');
        if (!clean || !clean.startsWith('gemini-') || clean.includes('/')) continue;
        if (!seen.has(clean)) {
          seen.add(clean);
          base.push(clean);
        }
      }
    }
    for (const m of this.models) {
      if (!seen.has(m)) {
        seen.add(m);
        base.push(m);
      }
    }

    const healthy: string[] = [];
    const cooled: string[] = [];
    for (const m of base) {
      const until = this.modelCooldownUntil.get(m) ?? 0;
      if (until > now) cooled.push(m);
      else healthy.push(m);
    }
    return [...healthy, ...cooled];
  }

  /**
   * Mengembalikan daftar key yang layak dicoba untuk `model` tertentu dalam urutan round-robin.
   * Key yang sedang cooldown 429/401/403 atau sudah diketahui 404 untuk model ini dilewati.
   */
  public keysForModel(model: string): PickedKey[] {
    const n = this.keys.length;
    if (n === 0) return [];
    const now = this.nowFn();
    const start = this.cursor % n;
    this.cursor = (this.cursor + 1) % n;

    const ready: PickedKey[] = [];
    for (let offset = 0; offset < n; offset += 1) {
      const idx = (start + offset) % n;
      const key = this.keys[idx];
      if (!key) continue;

      const keyUntil = this.keyCooldownUntil.get(idx) ?? 0;
      if (keyUntil > now) continue;

      const pairUntil = this.pairUnavailableUntil.get(`${idx}:${model}`) ?? 0;
      if (pairUntil > now) continue;

      ready.push({ index: idx, key, masked: maskApiKey(key) });
    }
    return ready;
  }

  public markKeyRateLimited(index: number, retryAfterHeader: string | null = null): void {
    const waitMs = parseRetryAfterMs(retryAfterHeader, this.rateLimitCooldownMs);
    this.keyCooldownUntil.set(index, this.nowFn() + waitMs);
  }

  public markKeyAuthError(index: number): void {
    this.keyCooldownUntil.set(index, this.nowFn() + this.authCooldownMs);
  }

  public markModelHighDemand(model: string): void {
    this.modelCooldownUntil.set(model, this.nowFn() + this.highDemandCooldownMs);
  }

  public markPairNotFound(index: number, model: string): void {
    this.pairUnavailableUntil.set(`${index}:${model}`, this.nowFn() + this.notFoundCooldownMs);
  }

  public markSuccess(index: number, model: string): void {
    this.keyCooldownUntil.delete(index);
    this.modelCooldownUntil.delete(model);
    this.pairUnavailableUntil.delete(`${index}:${model}`);
  }

  public getHealthSummary(): {
    totalKeys: number;
    activeKeys: number;
    totalModels: number;
    healthyModels: number;
  } {
    const now = this.nowFn();
    let activeKeys = 0;
    for (let i = 0; i < this.keys.length; i += 1) {
      if ((this.keyCooldownUntil.get(i) ?? 0) <= now) activeKeys += 1;
    }
    let healthyModels = 0;
    for (const m of this.models) {
      if ((this.modelCooldownUntil.get(m) ?? 0) > now) continue;
      if (this.keys.some((_, i) => (this.keyCooldownUntil.get(i) ?? 0) <= now
        && (this.pairUnavailableUntil.get(`${i}:${m}`) ?? 0) <= now)) healthyModels += 1;
    }
    return {
      totalKeys: this.keys.length,
      activeKeys,
      totalModels: this.models.length,
      healthyModels,
    };
  }
}
