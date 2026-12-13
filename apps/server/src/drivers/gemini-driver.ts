import {
  type AgentConfig,
  type GatewayHealth,
  type JsonSchema,
  type ToolDefinition,
  type ToolName,
  TOOL_DEFINITIONS,
  actionsToToolCalls,
  extractEnvelope,
  isToolName,
  managerOf,
  repairInstruction,
} from '@office/shared';
import type { OfficeCore } from '../core/office-core';
import { buildSystemPrompt, buildTurnPrompt } from '../prompts';
import type { AgentDriver, AgentTurnInput, AgentTurnResult, DriverStepRecord } from './types';
import { GeminiKeyPool, maskApiKey } from './gemini-pool';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_REQUEST_TIMEOUT_MS = 35_000;

interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  functionCall?: {
    id?: string;
    name: string;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    id?: string;
    name: string;
    response: Record<string, unknown>;
  };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiFunctionDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

interface GeminiApiResponse {
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    content?: {
      role?: string;
      parts?: GeminiPart[];
    };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

interface ParsedGeminiCompletion {
  text: string;
  rawModelParts: GeminiPart[];
  toolCalls: Array<{
    id?: string;
    name: string;
    args: Record<string, unknown>;
  }>;
  tokensIn: number;
  tokensOut: number;
}

type SingleCallOutcome =
  | { ok: true; parsed: ParsedGeminiCompletion }
  | {
      ok: false;
      status: number;
      message: string;
      retryAfter: string | null;
    };

/**
 * Membersihkan JsonSchema internal agar 100% kompatibel dengan spesifikasi
 * `functionDeclarations` Gemini REST API (menghapus `$schema` / `additionalProperties`).
 */
export function sanitizeSchemaForGemini(schema: JsonSchema | Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const src = schema as Record<string, unknown>;

  if (typeof src.type === 'string') {
    out.type = src.type.toUpperCase();
  }
  if (typeof src.description === 'string') {
    out.description = src.description;
  }
  if (Array.isArray(src.enum)) {
    out.enum = src.enum;
  }
  if (Array.isArray(src.required) && src.required.length > 0) {
    out.required = src.required;
  }
  if (src.properties && typeof src.properties === 'object') {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src.properties as Record<string, unknown>)) {
      if (v && typeof v === 'object') {
        props[k] = sanitizeSchemaForGemini(v as Record<string, unknown>);
      }
    }
    out.properties = props;
  }
  if (src.items && typeof src.items === 'object') {
    out.items = sanitizeSchemaForGemini(src.items as Record<string, unknown>);
  }
  return out;
}

export function toGeminiFunctionDeclarations(
  tools: readonly ToolDefinition[] = TOOL_DEFINITIONS,
): GeminiFunctionDeclaration[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: sanitizeSchemaForGemini(tool.jsonSchema),
  }));
}

export function parseGeminiResponse(data: GeminiApiResponse): ParsedGeminiCompletion {
  const candidateParts = data.candidates?.[0]?.content?.parts;
  const parts = Array.isArray(candidateParts) ? candidateParts : [];
  const textChunks: string[] = [];
  const toolCalls: Array<{ id?: string; name: string; args: Record<string, unknown> }> = [];

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    // Jangan ikutkan teks internal thinking ke ucapan agen
    if (typeof part.text === 'string' && !part.thought) {
      textChunks.push(part.text);
    }
    if (part.functionCall && part.functionCall.name) {
      toolCalls.push({
        ...(part.functionCall.id ? { id: part.functionCall.id } : {}),
        name: part.functionCall.name,
        args:
          part.functionCall.args && typeof part.functionCall.args === 'object'
            ? part.functionCall.args
            : {},
      });
    }
  }

  return {
    text: textChunks.join('').trim(),
    rawModelParts: parts,
    toolCalls,
    tokensIn: data.usageMetadata?.promptTokenCount ?? 0,
    tokensOut: data.usageMetadata?.candidatesTokenCount ?? 0,
  };
}

export interface GeminiDriverOptions {
  fetchImpl?: typeof fetch;
  apiBase?: string;
  /** Batas waktu per panggilan HTTP ke Gemini agar model macet cepat fallback (default 35 dtk). */
  requestTimeoutMs?: number;
}

export class GeminiDriver implements AgentDriver {
  private readonly core: OfficeCore;
  private readonly pool: GeminiKeyPool;
  private readonly fetchImpl: typeof fetch;
  private readonly apiBase: string;
  private readonly requestTimeoutMs: number;
  private readonly declarations: GeminiFunctionDeclaration[];

  constructor(core: OfficeCore, pool: GeminiKeyPool, options: GeminiDriverOptions = {}) {
    this.core = core;
    this.pool = pool;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.apiBase = (options.apiBase ?? GEMINI_API_BASE).replace(/\/$/, '');
    this.requestTimeoutMs = options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.declarations = toGeminiFunctionDeclarations();
  }

  public async checkHealth(): Promise<GatewayHealth> {
    const checkedAt = new Date().toISOString();
    const { totalKeys, activeKeys, totalModels, healthyModels } = this.pool.getHealthSummary();

    if (totalKeys === 0) {
      return {
        status: 'offline',
        baseUrl: this.apiBase,
        checkedAt,
        detail: 'Tidak ada GOOGLE_API_KEYS yang dikonfigurasi',
      };
    }

    if (activeKeys === 0) {
      return {
        status: 'degraded',
        baseUrl: this.apiBase,
        checkedAt,
        detail: `Gemini API: semua ${totalKeys} key sedang cooldown`,
      };
    }

    if (healthyModels === 0) {
      return {
        status: 'degraded',
        baseUrl: this.apiBase,
        checkedAt,
        detail: `Gemini API: ${activeKeys}/${totalKeys} key aktif, tidak ada pasangan key–model yang siap`,
      };
    }

    return {
      status: 'online',
      baseUrl: this.apiBase,
      checkedAt,
      detail: `Gemini API (${activeKeys}/${totalKeys} key siap, ${healthyModels}/${totalModels} model sehat)`,
    };
  }

  public async runTurn(input: AgentTurnInput): Promise<AgentTurnResult> {
    const { agent, unreadMessages, activeTasks, recentContext, maxSteps, signal } = input;
    const lang = this.core.getLanguage();
    const quota = this.core.getQuota(agent.id);

    const systemPrompt = buildSystemPrompt({
      role: agent.role,
      lang,
      config: this.core.config,
      maxSteps,
      toolMode: agent.toolMode,
    });

    const userPrompt = buildTurnPrompt({
      lang,
      unreadMessages,
      activeTasks,
      recentContext,
      maxSteps,
      quotaUsed: quota.used,
      quotaCap: quota.cap,
    });

    const contents: GeminiContent[] = [{ role: 'user', parts: [{ text: userPrompt }] }];
    const steps: DriverStepRecord[] = [];
    let finalText = '';
    let modelUsed = this.pool.modelChain[0] ?? agent.model;
    let repairUsed = false;
    let anyToolExecuted = false;

    for (let step = 1; step <= maxSteps; step += 1) {
      if (signal.aborted) {
        throw new Error('Turn dibatalkan (AbortSignal)');
      }

      const currentQuota = this.core.getQuota(agent.id);
      if (currentQuota.cap > 0 && currentQuota.used >= currentQuota.cap) {
        this.core.setAgentStatus(
          agent.id,
          'offline',
          `Kuota harian habis (${currentQuota.used}/${currentQuota.cap})`,
        );
        break;
      }

      this.core.setAgentStatus(agent.id, 'thinking', `Langkah ${step}/${maxSteps}`);

      await this.core.waitForRateSlot(signal);
      const callResult = await this.callWithFallbacks(
        agent,
        systemPrompt,
        contents,
        signal,
      );
      modelUsed = callResult.modelUsed;
      const { parsed } = callResult;

      this.core.recordUsage(agent.id, parsed.tokensIn, parsed.tokensOut);

      // Kasus 1: Native Gemini functionCall
      if (parsed.toolCalls.length > 0) {
        if (parsed.text) {
          finalText = parsed.text;
          this.core.agentSay(agent.id, parsed.text, 'focused');
        }

        // Pertahankan parts asli model (termasuk thoughtSignature pada Gemini 3.x)
        contents.push({
          role: 'model',
          parts: parsed.rawModelParts,
        });

        const responseParts: GeminiPart[] = [];
        let turnFinished = false;

        for (const tc of parsed.toolCalls) {
          if (!isToolName(tc.name)) {
            const errMsg = `Tool "${tc.name}" tidak dikenal.`;
            steps.push({ seq: steps.length + 1, kind: 'error', name: tc.name, output: errMsg });
            responseParts.push({
              functionResponse: {
                ...(tc.id ? { id: tc.id } : {}),
                name: tc.name,
                response: { ok: false, output: errMsg },
              },
            });
            continue;
          }

          this.core.setAgentStatus(agent.id, 'working', `Menjalankan ${tc.name}`);
          const execResult = await this.core.executeTool(
            agent.id,
            tc.name as ToolName,
            tc.args,
            { signal },
          );
          anyToolExecuted = true;
          steps.push({
            seq: steps.length + 1,
            kind: 'tool',
            name: tc.name,
            input: tc.args,
            output: execResult.output,
          });
          responseParts.push({
            functionResponse: {
              ...(tc.id ? { id: tc.id } : {}),
              name: tc.name,
              response: { ok: execResult.ok, output: execResult.output },
            },
          });

          if (execResult.finished) {
            turnFinished = true;
            if (!finalText) finalText = execResult.output;
            break;
          }
        }

        contents.push({ role: 'user', parts: responseParts });
        if (turnFinished) break;
        continue;
      }

      // Kasus 2: Teks tanpa native tool_calls — coba ekstraksi JSON envelope
      const envResult = extractEnvelope(parsed.text);
      if (envResult.ok && (envResult.envelope.actions.length > 0 || envResult.envelope.say)) {
        const { envelope } = envResult;
        if (envelope.say) {
          finalText = envelope.say;
          this.core.agentSay(agent.id, envelope.say, envelope.emotion);
        }
        contents.push({ role: 'model', parts: [{ text: parsed.text }] });

        const mappedCalls = actionsToToolCalls(envelope.actions);
        if (mappedCalls.length === 0) break;

        const toolFeedback: string[] = [];
        let turnFinished = false;
        for (const mc of mappedCalls) {
          this.core.setAgentStatus(agent.id, 'working', `Menjalankan ${mc.name}`);
          const execResult = await this.core.executeTool(agent.id, mc.name, mc.input, { signal });
          anyToolExecuted = true;
          steps.push({
            seq: steps.length + 1,
            kind: 'tool',
            name: mc.name,
            input: mc.input,
            output: execResult.output,
          });
          toolFeedback.push(`[${mc.name}]: ${execResult.output}`);
          if (execResult.finished) {
            turnFinished = true;
            break;
          }
        }
        if (turnFinished) break;
        contents.push({ role: 'user', parts: [{ text: `Hasil tool:\n${toolFeedback.join('\n')}` }] });
        continue;
      }

      // Mode JSON envelope gagal parse -> coba 1x repair
      if (agent.toolMode === 'json' && !envResult.ok && !repairUsed) {
        repairUsed = true;
        contents.push({ role: 'model', parts: [{ text: parsed.text }] });
        contents.push({ role: 'user', parts: [{ text: repairInstruction(lang, envResult.error) }] });
        continue;
      }

      // Kasus 3: Jawaban teks biasa
      if (parsed.text) {
        finalText = parsed.text;
        steps.push({ seq: steps.length + 1, kind: 'text', output: parsed.text });
        this.core.agentSay(agent.id, parsed.text, 'neutral');
        if (!anyToolExecuted) {
          const lastSender =
            [...unreadMessages].reverse().find((m) => m.sender !== 'system' && m.sender !== agent.id)
              ?.sender ?? (agent.role === 'manager' ? 'ceo' : managerOf(this.core.config).id);
          this.core.sendMessage({
            sender: agent.id,
            to: lastSender,
            body: parsed.text,
          });
        }
      }
      break;
    }

    return {
      finalText: finalText || 'Selesai.',
      modelUsed,
      steps,
    };
  }

  private async callWithFallbacks(
    agent: AgentConfig,
    systemPrompt: string,
    contents: GeminiContent[],
    signal: AbortSignal,
  ): Promise<{ parsed: ParsedGeminiCompletion; modelUsed: string }> {
    if (this.pool.keyCount === 0) {
      throw new Error('Tidak ada GOOGLE_API_KEYS / GEMINI_API_KEYS yang dikonfigurasi di .env');
    }

    const models = this.pool.orderedModels([agent.model, ...agent.fallbacks]);
    const includeTools = agent.toolMode === 'tools';
    let lastError = '';

    for (const model of models) {
      const keys = this.pool.keysForModel(model);
      if (keys.length === 0) {
        if (!lastError) {
          lastError = `[${model}] semua key sedang cooldown/tidak mendukung model ini`;
        }
        continue;
      }

      for (const picked of keys) {
        if (signal.aborted) {
          throw new Error('Turn dibatalkan (AbortSignal)');
        }

        const outcome = await this.callSingle(
          model,
          picked.key,
          includeTools,
          systemPrompt,
          contents,
          signal,
        );

        if (outcome.ok) {
          this.pool.markSuccess(picked.index, model);
          return { parsed: outcome.parsed, modelUsed: model };
        }

        lastError = `[${model} @ ${picked.masked}] HTTP ${outcome.status}: ${outcome.message}`;

        if (outcome.status === 429) {
          // Rate limit pada key ini -> cooldown key, coba key berikutnya pada model yang sama
          this.pool.markKeyRateLimited(picked.index, outcome.retryAfter);
          continue;
        }

        if (outcome.status === 401 || outcome.status === 403) {
          this.pool.markKeyAuthError(picked.index);
          continue;
        }

        if (outcome.status === 404) {
          // Model tidak tersedia pada key ini (mis. model lama pada key AQ.Ab8...)
          this.pool.markPairNotFound(picked.index, model);
          continue;
        }

        if (outcome.status === 503 || outcome.status === 500 || outcome.status === 502 || outcome.status === 504) {
          // High demand / gangguan server untuk model ini -> langsung turun satu tingkat ke model berikutnya
          this.pool.markModelHighDemand(model);
          break;
        }

        // Respons kosong atau error lain pada model ini -> turun ke model berikutnya
        break;
      }
    }

    throw new Error(
      `Semua model & key Gemini gagal untuk ${agent.id}: ${lastError || 'Tidak ada model Gemini kandidat'}`,
    );
  }

  private async callSingle(
    model: string,
    apiKey: string,
    includeTools: boolean,
    systemPrompt: string,
    contents: GeminiContent[],
    signal: AbortSignal,
  ): Promise<SingleCallOutcome> {
    const url = `${this.apiBase}/models/${encodeURIComponent(model)}:generateContent`;
    const body: Record<string, unknown> = {
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents,
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 1500,
      },
    };

    if (includeTools) {
      body.tools = [{ functionDeclarations: this.declarations }];
    }

    const attemptSignal =
      this.requestTimeoutMs > 0
        ? AbortSignal.any([signal, AbortSignal.timeout(this.requestTimeoutMs)])
        : signal;

    let res: Response;
    let raw: string;
    try {
      res = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
        signal: attemptSignal,
      });
      raw = await res.text();
    } catch (err) {
      // Hanya lempar balik bila giliran sendiri dibatalkan; timeout per-request (504) memicu fallback model.
      if (signal.aborted) throw err;
      const isTimeout = attemptSignal.aborted;
      const msg = isTimeout
        ? `Timeout permintaan (${Math.max(1, Math.round(this.requestTimeoutMs / 1000))} dtk)`
        : err instanceof Error
          ? err.message
          : String(err);
      return {
        ok: false,
        status: isTimeout ? 504 : 503,
        message: msg.replaceAll(apiKey, maskApiKey(apiKey)),
        retryAfter: null,
      };
    }

    let parsedJson: GeminiApiResponse = {};
    try {
      const decoded: unknown = JSON.parse(raw);
      if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
        parsedJson = decoded as GeminiApiResponse;
      }
    } catch {
      // biarkan objek kosong
    }

    if (!res.ok) {
      const errMsg = (parsedJson.error?.message ?? raw.slice(0, 240) ?? res.statusText)
        .replace(/\s+/g, ' ')
        .replaceAll(apiKey, maskApiKey(apiKey))
        .trim();

      // Jika model menolak `tools` dengan HTTP 400, ulangi sekali tanpa tools (mode envelope JSON)
      if (res.status === 400 && includeTools && /tool|function/i.test(errMsg)) {
        return this.callSingle(model, apiKey, false, systemPrompt, contents, signal);
      }

      return {
        ok: false,
        status: res.status,
        message: errMsg.slice(0, 240),
        retryAfter: res.headers.get('retry-after'),
      };
    }

    const parsed = parseGeminiResponse(parsedJson);
    if (parsed.text || parsed.toolCalls.length > 0) return { ok: true, parsed };

    const reason = parsedJson.promptFeedback?.blockReason ?? parsedJson.candidates?.[0]?.finishReason;
    const detail = typeof reason === 'string' && /^[A-Z_]{1,48}$/.test(reason)
      ? ` (${reason})`
      : '';
    return { ok: false, status: res.status, message: `Respons Gemini tidak memiliki jawaban atau aksi${detail}`, retryAfter: null };
  }
}
