import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseOfficeConfig } from '@office/shared';
import { OfficeDb } from '../db';
import { OfficeCore } from '../core/office-core';
import { OfficeScheduler } from '../core/scheduler';
import { MockDriver } from './mock-driver';
import {
  DEFAULT_GEMINI_MODELS,
  GeminiKeyPool,
  loadGeminiKeysFromEnv,
  loadGeminiModelsFromEnv,
  maskApiKey,
} from './gemini-pool';
import { GeminiDriver, sanitizeSchemaForGemini } from './gemini-driver';

function createTestCore() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-gemini-test-'));
  const rawConfig = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '../../../../office.config.json'), 'utf8'),
  );
  const config = parseOfficeConfig(rawConfig);
  const db = new OfficeDb(':memory:');
  const core = new OfficeCore({ config, db, workspaceDir: tmpDir });
  return { core, db, tmpDir };
}

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('GeminiKeyPool & env loaders', () => {
  it('loads comma-separated GOOGLE_API_KEYS, strips quotes/spaces, and deduplicates', () => {
    const keys = loadGeminiKeysFromEnv({
      GOOGLE_API_KEYS: ' "key-a" , key-b, key-a , key-c ',
      GEMINI_API_KEYS: 'key-c,key-d',
      GOOGLE_API_KEY_2: 'key-e',
    });
    expect(keys).toEqual(['key-a', 'key-b', 'key-c', 'key-d', 'key-e']);
  });

  it('uses default descending model chain when GEMINI_MODELS is unset', () => {
    expect(loadGeminiModelsFromEnv({})).toEqual([...DEFAULT_GEMINI_MODELS]);
    expect(
      loadGeminiModelsFromEnv({ GEMINI_MODELS: 'models/gemini-3.8-flash, gemini-3.5-flash-lite' }),
    ).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
  });

  it('rotates keys round-robin and skips rate-limited or 404 pairs', () => {
    let now = 1_000;
    const pool = new GeminiKeyPool({
      keys: ['key-1111111111', 'key-2222222222', 'key-3333333333'],
      models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
      rateLimitCooldownMs: 60_000,
      notFoundCooldownMs: 120_000,
      now: () => now,
    });

    expect(pool.keysForModel('gemini-3.8-flash').map((k) => k.index)).toEqual([0, 1, 2]);
    expect(pool.keysForModel('gemini-3.8-flash').map((k) => k.index)).toEqual([1, 2, 0]);

    pool.markKeyRateLimited(1);
    pool.markPairNotFound(2, 'gemini-3.8-flash');
    expect(pool.keysForModel('gemini-3.8-flash').map((k) => k.index)).toEqual([0]);
    // Key 2 masih bisa dipakai untuk model lain yang bukan 404
    expect(pool.keysForModel('gemini-3.5-flash-lite').map((k) => k.index)).toEqual([0, 2]);

    // Setelah cooldown 60 dtk lewat, key 1 aktif lagi
    now += 61_000;
    expect(pool.keysForModel('gemini-3.5-flash-lite').map((k) => k.index)).toContain(1);
  });

  it('demotes high-demand 503 models behind healthy lower-tier models', () => {
    let now = 10_000;
    const pool = new GeminiKeyPool({
      keys: ['key-1111111111'],
      models: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite'],
      highDemandCooldownMs: 45_000,
      now: () => now,
    });

    pool.markModelHighDemand('gemini-3.8-flash');
    expect(pool.orderedModels()).toEqual([
      'gemini-3.7-flash',
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
    ]);

    now += 46_000;
    expect(pool.orderedModels()).toEqual([
      'gemini-3.8-flash',
      'gemini-3.7-flash',
      'gemini-3.5-flash-lite',
    ]);
  });

  it('masks keys safely', () => {
    expect(maskApiKey('AQ.Ab8RN6abcdefEOCw')).toBe('AQ.Ab8...EOCw');
    expect(maskApiKey('short')).toBe('***');
  });
});

describe('GeminiDriver', () => {
  it('sanitizes JSON schema into Gemini uppercase type schema', () => {
    const out = sanitizeSchemaForGemini({
      type: 'object',
      properties: {
        to: { type: 'string', description: 'target' },
        items: { type: 'array', items: { type: 'string' } },
      },
      required: ['to'],
      additionalProperties: false,
    });
    expect(out.type).toBe('OBJECT');
    expect(out.additionalProperties).toBeUndefined();
    expect((out.properties as Record<string, Record<string, unknown>>).to?.type).toBe('STRING');
  });

  it('falls back one model tier on 503 and rotates key on 429, preserving thoughtSignature on tool call', async () => {
    const { core, db } = createTestCore();
    const raka = core.getAgentConfig('raka')!;
    core.sendMessage({ sender: 'ceo', to: 'raka', body: 'Halo Raka, cek tim.' });
    const unread = core.readInbox('raka', 10, true);

    const calls: Array<{ url: string; key: string | null; body: Record<string, unknown> }> = [];
    let rateLimitedKey: string | null = null;
    let toolCallSent = false;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const key = headers.get('x-goog-api-key');
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      calls.push({ url, key, body });

      // Panggilan 1: gemini-3.8-flash kena 503 high demand -> langsung turun ke gemini-3.7-flash
      if (url.includes('gemini-3.8-flash')) {
        return jsonResponse(503, { error: { message: 'This model is currently experiencing high demand.' } });
      }
      // Panggilan 2: key pertama yang menyentuh gemini-3.7-flash kena 429 -> ganti ke key lain pada model yang sama
      if (url.includes('gemini-3.7-flash') && !rateLimitedKey) {
        rateLimitedKey = key;
        return jsonResponse(429, { error: { message: 'Rate limit exceeded' } }, { 'retry-after': '30' });
      }
      // Panggilan 3: key kedua pada gemini-3.7-flash -> kembalikan functionCall list_team + thoughtSignature
      if (!toolCallSent) {
        toolCallSent = true;
        return jsonResponse(200, {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    thoughtSignature: 'sig-abc-123',
                    functionCall: { id: 'fc_1', name: 'list_team', args: {} },
                  },
                ],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 25 },
        });
      }
      // Panggilan 4: setelah functionResponse dikirim balik -> jawaban akhir
      return jsonResponse(200, {
        candidates: [
          {
            content: {
              role: 'model',
              parts: [{ text: 'Tim lengkap 10 agen siap bekerja, CEO.' }],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 180, candidatesTokenCount: 15 },
      });
    };

    const pool = new GeminiKeyPool({
      keys: ['AQ.key1_secret_1111', 'AQ.key2_secret_2222'],
      models: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite'],
    });
    const driver = new GeminiDriver(core, pool, { fetchImpl: mockFetch });

    const res = await driver.runTurn({
      agent: raka,
      unreadMessages: unread,
      activeTasks: [],
      recentContext: [],
      maxSteps: 4,
      signal: new AbortController().signal,
    });

    expect(res.modelUsed).toBe('gemini-3.7-flash');
    expect(res.finalText).toContain('Tim lengkap');
    expect(res.steps.some((s) => s.kind === 'tool' && s.name === 'list_team')).toBe(true);

    // Pastikan panggilan 1 = 3.8-flash (503), panggilan 2 = 3.7-flash (429), panggilan 3 = 3.7-flash dengan key berbeda (200)
    expect(calls[0]?.url).toContain('gemini-3.8-flash');
    expect(calls[1]?.url).toContain('gemini-3.7-flash');
    expect(calls[2]?.url).toContain('gemini-3.7-flash');
    expect(calls[2]?.key).not.toBe(calls[1]?.key);

    // Pastikan thoughtSignature dipertahankan pada turn model di panggilan 4
    const step2Contents = calls[3]?.body.contents as Array<{
      role: string;
      parts: Array<{ thoughtSignature?: string; functionResponse?: { name: string } }>;
    }>;
    expect(step2Contents[1]?.role).toBe('model');
    expect(step2Contents[1]?.parts[0]?.thoughtSignature).toBe('sig-abc-123');
    expect(step2Contents[2]?.role).toBe('user');
    expect(step2Contents[2]?.parts[0]?.functionResponse?.name).toBe('list_team');

    db.close();
  });

  it('never leaks raw API keys in error messages when all keys fail', async () => {
    const { core, db } = createTestCore();
    const raka = core.getAgentConfig('raka')!;
    const secretKey = 'AQ.SUPER_SECRET_RAW_KEY_9999';

    const mockFetch: typeof fetch = async () =>
      jsonResponse(403, { error: { message: `Invalid key ${secretKey}` } });

    const pool = new GeminiKeyPool({
      keys: [secretKey],
      models: ['gemini-3.8-flash'],
    });
    const driver = new GeminiDriver(core, pool, { fetchImpl: mockFetch });

    let caught = '';
    try {
      await driver.runTurn({
        agent: raka,
        unreadMessages: [],
        activeTasks: [],
        recentContext: [],
        maxSteps: 1,
        signal: new AbortController().signal,
      });
    } catch (err) {
      caught = err instanceof Error ? err.message : String(err);
    }

    expect(caught).toMatch(/AQ\.SUP\.\.\.9999/);
    expect(caught).not.toContain(secretKey);

    db.close();
  });

  it('reports Gemini pool health via scheduler without pinging 9router', async () => {
    const { core, db } = createTestCore();
    let fetchCalled = false;
    const guardFetch: typeof fetch = async () => {
      fetchCalled = true;
      throw new Error('Tidak boleh memanggil HTTP saat cek kesehatan Gemini/Mock');
    };

    let now = 5_000;
    const pool = new GeminiKeyPool({
      keys: ['AQ.key1_secret_1111', 'AQ.key2_secret_2222'],
      models: ['gemini-3.8-flash', 'gemini-3.6-flash'],
      rateLimitCooldownMs: 60_000,
      highDemandCooldownMs: 45_000,
      now: () => now,
    });
    const driver = new GeminiDriver(core, pool, { fetchImpl: guardFetch });
    const scheduler = new OfficeScheduler(core, driver, { autoWake: false });

    const origFetch = globalThis.fetch;
    globalThis.fetch = guardFetch;
    try {
      // Sehat: 2/2 key, 2/2 model
      await scheduler.checkGatewayHealth();
      expect(core.getGatewayHealth().status).toBe('online');
      expect(core.getGatewayHealth().baseUrl).toContain('generativelanguage.googleapis.com');
      expect(core.getGatewayHealth().detail).toContain('2/2 key siap');
      expect(fetchCalled).toBe(false);

      // Semua key cooldown -> degraded
      pool.markKeyRateLimited(0);
      pool.markKeyRateLimited(1);
      await scheduler.checkGatewayHealth();
      expect(core.getGatewayHealth().status).toBe('degraded');
      expect(core.getGatewayHealth().detail).toContain('cooldown');

      // Setelah cooldown lewat & semua model 503 -> degraded
      now += 61_000;
      pool.markModelHighDemand('gemini-3.8-flash');
      pool.markModelHighDemand('gemini-3.6-flash');
      await scheduler.checkGatewayHealth();
      expect(core.getGatewayHealth().status).toBe('degraded');
      expect(core.getGatewayHealth().detail).toContain('tidak ada pasangan');

      // Semua pasangan 404 walau key dan model sudah keluar dari cooldown.
      now += 46_000;
      for (const model of pool.modelChain) {
        pool.markPairNotFound(0, model);
        pool.markPairNotFound(1, model);
      }
      await scheduler.checkGatewayHealth();
      expect(core.getGatewayHealth().status).toBe('degraded');
      pool.markSuccess(1, 'gemini-3.6-flash');
      await scheduler.checkGatewayHealth();
      expect(core.getGatewayHealth().status).toBe('online');

      // Tanpa key -> offline
      const emptyScheduler = new OfficeScheduler(
        core,
        new GeminiDriver(core, new GeminiKeyPool({ keys: [] }), { fetchImpl: guardFetch }),
        { autoWake: false },
      );
      await emptyScheduler.checkGatewayHealth();
      expect(core.getGatewayHealth().status).toBe('offline');

      // MockDriver -> online tanpa fetch
      const mockScheduler = new OfficeScheduler(core, new MockDriver(core), { autoWake: false });
      await mockScheduler.checkGatewayHealth();
      expect(core.getGatewayHealth().status).toBe('online');
      expect(core.getGatewayHealth().baseUrl).toBe('mock://local');
      expect(fetchCalled).toBe(false);
    } finally {
      globalThis.fetch = origFetch;
      db.close();
    }
  });

  it('tries the next model for a blocked HTTP 200 and rejects when every response is empty', async () => {
    const { core, db } = createTestCore();
    try {
      const agent = core.getAgentConfig('raka')!;
      const input = { agent, unreadMessages: [], activeTasks: [], recentContext: [],
        maxSteps: 1, signal: new AbortController().signal };
      const pool = () => new GeminiKeyPool({ keys: ['key-fixture'], models: ['gemini-fallback'] });
      let calls = 0;
      const fallback = new GeminiDriver(core, pool(), { fetchImpl: async () => {
        if (++calls === 1) return jsonResponse(200, { promptFeedback: { blockReason: 'SAFETY' } });
        return jsonResponse(200, { candidates: [{ content: { parts: [{ text: 'Sudah saya periksa.' }] } }] });
      } });
      const result = await fallback.runTurn(input);
      expect(calls).toBe(2);
      expect(result.finalText).toBe('Sudah saya periksa.');
      expect(result.modelUsed).not.toBe(agent.model);

      const empty = new GeminiDriver(core, pool(), { fetchImpl: async () => jsonResponse(200, null) });
      await expect(empty.runTurn(input)).rejects.toThrow('Respons Gemini tidak memiliki jawaban atau aksi');
    } finally {
      db.close();
    }
  });

  it('times out a stalled model request and falls back to the next model tier', async () => {
    const { core, db } = createTestCore();
    const raka = core.getAgentConfig('raka')!;
    const calls: string[] = [];

    const mockFetch: typeof fetch = (input, init) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('gemini-3.8-flash')) {
        // Simulasikan model macet sampai attemptSignal timeout
        return new Promise<Response>((_resolve, reject) => {
          const onAbort = () => reject(init?.signal?.reason ?? new Error('Aborted'));
          if (init?.signal?.aborted) {
            onAbort();
            return;
          }
          init?.signal?.addEventListener('abort', onAbort, { once: true });
        });
      }
      return Promise.resolve(
        jsonResponse(200, {
          candidates: [{ content: { role: 'model', parts: [{ text: 'Fallback berhasil.' }] } }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
        }),
      );
    };

    const pool = new GeminiKeyPool({
      keys: ['AQ.key1_secret_1111'],
      models: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash'],
    });
    const driver = new GeminiDriver(core, pool, {
      fetchImpl: mockFetch,
      requestTimeoutMs: 40,
    });

    const res = await driver.runTurn({
      agent: raka,
      unreadMessages: [],
      activeTasks: [],
      recentContext: [],
      maxSteps: 1,
      signal: new AbortController().signal,
    });

    expect(res.modelUsed).toBe('gemini-3.7-flash');
    expect(res.finalText).toBe('Fallback berhasil.');
    expect(calls[0]).toContain('gemini-3.8-flash');
    expect(calls[1]).toContain('gemini-3.7-flash');
    db.close();
  });

  it('omits functionResponse.id when Gemini functionCall did not include an id', async () => {
    const { core, db } = createTestCore();
    const raka = core.getAgentConfig('raka')!;
    const bodies: Array<Record<string, unknown>> = [];
    let step = 0;

    const mockFetch: typeof fetch = async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      step += 1;
      if (step === 1) {
        return jsonResponse(200, {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ functionCall: { name: 'list_team', args: {} } }],
              },
            },
          ],
        });
      }
      return jsonResponse(200, {
        candidates: [{ content: { role: 'model', parts: [{ text: 'Selesai cek tim.' }] } }],
      });
    };

    const pool = new GeminiKeyPool({
      keys: ['AQ.key1_secret_1111'],
      models: ['gemini-3.6-flash'],
    });
    const driver = new GeminiDriver(core, pool, { fetchImpl: mockFetch });

    const res = await driver.runTurn({
      agent: raka,
      unreadMessages: [],
      activeTasks: [],
      recentContext: [],
      maxSteps: 3,
      signal: new AbortController().signal,
    });

    expect(res.finalText).toBe('Selesai cek tim.');
    const secondContents = bodies[1]?.contents as Array<{
      role: string;
      parts: Array<{ functionResponse?: { id?: string; name: string } }>;
    }>;
    const fnResp = secondContents[2]?.parts[0]?.functionResponse;
    expect(fnResp?.name).toBe('list_team');
    expect('id' in (fnResp ?? {})).toBe(false);
    db.close();
  });
});
