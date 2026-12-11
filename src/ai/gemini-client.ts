import {
  DEFAULT_CHAT_MODEL,
  DEFAULT_GEMINI_BASE_URL,
  DEFAULT_IMAGE_MODEL,
  type GeminiConfig,
} from '../config/env.js';

export type AspectRatio = '1:1' | '16:9' | '9:16';

export interface GeminiFunctionDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface GeminiFunctionCall {
  name: string;
  args: Record<string, unknown>;
}

export interface GeminiFunctionResponse {
  name: string;
  response: Record<string, unknown>;
}

export interface GeminiPart {
  text?: string;
  functionCall?: GeminiFunctionCall;
  functionResponse?: GeminiFunctionResponse;
  inlineData?: { mimeType?: string; data?: string };
  inline_data?: { mime_type?: string; data?: string };
  thoughtSignature?: string;
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface GenerateChatInput {
  systemInstruction: string;
  contents: GeminiContent[];
  tools?: GeminiFunctionDeclaration[];
  temperature?: number;
  maxOutputTokens?: number;
  signal?: AbortSignal;
}

export interface GenerateChatResult {
  text: string;
  functionCalls: GeminiFunctionCall[];
  model: string;
  finishReason?: string;
  parts: GeminiPart[];
}

export interface GenerateImageInput {
  prompt: string;
  aspectRatio: AspectRatio;
}

export interface GeneratedImageResult {
  buffer: Buffer;
  mimeType: string;
  model: string;
  aspectRatio: AspectRatio;
  durationMs: number;
  caption?: string;
}

export class GeminiApiError extends Error {
  readonly status: number;
  readonly model: string;

  constructor(message: string, status: number, model: string) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
    this.model = model;
  }
}

const CHAT_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
];

const IMAGE_FALLBACK_MODELS = [
  'gemini-2.5-flash-image',
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-lite-image',
  'gemini-3-pro-image',
  'imagen-4.0-generate-001',
];

export interface GeminiClientOptions {
  apiKey: string;
  baseUrl?: string;
  chatModel?: string;
  imageModel?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

/**
 * Cliente HTTP nativo para la Gemini Developer API (Google AI Studio).
 * Siguiendo el patrón de resiliencia de PartidaApp:
 * - AbortController timeout por request
 * - Reintentos con backoff ante 429 / 503
 * - Fallback automático entre modelos candidatos
 * - Soporte tanto para chat + function calling como para generación de imágenes (Gemini Image + Imagen)
 */
export class GeminiClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly chatModel: string;
  private readonly imageModel: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepImpl: (ms: number) => Promise<void>;

  constructor(options: GeminiClientOptions | GeminiConfig) {
    this.apiKey = options.apiKey.trim();
    this.baseUrl = (options.baseUrl ?? DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, '');
    this.chatModel = options.chatModel?.trim() || DEFAULT_CHAT_MODEL;
    this.imageModel = options.imageModel?.trim() || DEFAULT_IMAGE_MODEL;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.fetchImpl = 'fetchImpl' in options && options.fetchImpl ? options.fetchImpl : fetch;
    this.sleepImpl =
      'sleepImpl' in options && options.sleepImpl
        ? options.sleepImpl
        : (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  }

  private get candidateChatModels(): string[] {
    return Array.from(new Set([this.chatModel, ...CHAT_FALLBACK_MODELS]));
  }

  private get candidateImageModels(): string[] {
    return Array.from(new Set([this.imageModel, ...IMAGE_FALLBACK_MODELS]));
  }

  async generateChat(input: GenerateChatInput): Promise<GenerateChatResult> {
    let lastError: Error | null = null;

    for (const modelName of this.candidateChatModels) {
      const url = `${this.baseUrl}/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
      const maxAttempts = 2;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        input.signal?.throwIfAborted();
        const body: Record<string, unknown> = {
          system_instruction: {
            parts: [{ text: input.systemInstruction }],
          },
          contents: input.contents,
          generationConfig: {
            temperature: input.temperature ?? 0.15,
            maxOutputTokens: input.maxOutputTokens ?? 1024,
          },
        };

        if (input.tools && input.tools.length > 0) {
          body.tools = [{ functionDeclarations: input.tools }];
        }

        let res: Response;
        try {
          res = await this.fetchWithTimeout(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': this.apiKey,
            },
            body: JSON.stringify(body),
            signal: input.signal,
          });
        } catch (err) {
          input.signal?.throwIfAborted();
          lastError = this.wrapNetworkError(err, modelName);
          if (attempt < maxAttempts) {
            await this.sleepImpl(1000 * attempt);
            continue;
          }
          break;
        }

        if ((res.status === 429 || res.status === 503) && attempt < maxAttempts) {
          await this.sleepImpl(1200 * attempt);
          continue;
        }

        if (!res.ok) {
          const errorBody = await res.text().catch(() => '');
          lastError = new GeminiApiError(
            `Gemini Chat (${modelName}) HTTP ${res.status}: ${errorBody.slice(0, 300)}`,
            res.status,
            modelName,
          );
          if (res.status === 404 || res.status === 429 || res.status === 503) {
            break;
          }
          throw lastError;
        }

        const data = (await res.json()) as {
          candidates?: Array<{
            finishReason?: string;
            content?: { parts?: GeminiPart[] };
          }>;
        };

        const candidate = data.candidates?.[0];
        const parts = candidate?.content?.parts ?? [];
        const text = parts
          .map((p) => p.text ?? '')
          .join('')
          .trim();
        const functionCalls = parts
          .filter((p): p is GeminiPart & { functionCall: GeminiFunctionCall } =>
            Boolean(p.functionCall?.name),
          )
          .map((p) => ({
            name: p.functionCall.name,
            args: p.functionCall.args ?? {},
          }));

        return {
          text,
          functionCalls,
          model: modelName,
          finishReason: candidate?.finishReason,
          parts,
        };
      }
    }

    throw lastError ?? new GeminiApiError('Gemini Chat agotó todos los modelos candidatos', 503, this.chatModel);
  }

  async generateImage(input: GenerateImageInput): Promise<GeneratedImageResult> {
    let lastError: Error | null = null;
    let quotaError: GeminiApiError | null = null;

    for (const modelName of this.candidateImageModels) {
      const startedAt = Date.now();
      try {
        const result = modelName.toLowerCase().startsWith('imagen-')
          ? await this.callImagenPredict(modelName, input)
          : await this.callGeminiImageContent(modelName, input);

        return {
          ...result,
          model: modelName,
          aspectRatio: input.aspectRatio,
          durationMs: Date.now() - startedAt,
        };
      } catch (err) {
        if (err instanceof GeminiApiError) {
          if (err.status === 429 && !quotaError) {
            quotaError = err;
          }
          lastError = err;
          // 400 (modelo no soporta imagen/aspectRatio), 404 (no disponible), 429/503 (cuota/saturación) -> probar fallback
          if ([400, 403, 404, 429, 503].includes(err.status)) {
            continue;
          }
          throw err;
        }
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw (
      quotaError ??
      lastError ??
      new GeminiApiError(
        'Gemini Image agotó todos los modelos candidatos sin generar una imagen',
        503,
        this.imageModel,
      )
    );
  }

  private async callGeminiImageContent(
    modelName: string,
    input: GenerateImageInput,
  ): Promise<{ buffer: Buffer; mimeType: string; caption?: string }> {
    const url = `${this.baseUrl}/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
    const maxAttempts = 2;
    let modalities: string[] = ['IMAGE'];

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const body = {
        contents: [
          {
            role: 'user',
            parts: [{ text: input.prompt }],
          },
        ],
        generationConfig: {
          responseModalities: modalities,
          imageConfig: {
            aspectRatio: input.aspectRatio,
          },
        },
      };

      let res: Response;
      try {
        res = await this.fetchWithTimeout(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify(body),
        });
      } catch (err) {
        if (attempt < maxAttempts) {
          await this.sleepImpl(1200 * attempt);
          continue;
        }
        throw this.wrapNetworkError(err, modelName);
      }

      if (res.status === 400 && modalities.length === 1) {
        const errText = await res.text().catch(() => '');
        if (/responseModalities|TEXT/i.test(errText)) {
          modalities = ['TEXT', 'IMAGE'];
          continue;
        }
        throw new GeminiApiError(
          `Gemini Image (${modelName}) HTTP 400: ${errText.slice(0, 300)}`,
          400,
          modelName,
        );
      }

      if ((res.status === 429 || res.status === 503) && attempt < maxAttempts) {
        await this.sleepImpl(1500 * attempt);
        continue;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new GeminiApiError(
          `Gemini Image (${modelName}) HTTP ${res.status}: ${errText.slice(0, 300)}`,
          res.status,
          modelName,
        );
      }

      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: GeminiPart[] };
        }>;
      };

      const parts = data.candidates?.[0]?.content?.parts ?? [];
      let caption: string | undefined;

      for (const part of parts) {
        if (part.text) {
          caption = (caption ? `${caption}\n` : '') + part.text.trim();
        }
        const inline = part.inlineData ?? part.inline_data;
        const base64 = inline?.data;
        if (base64) {
          const mimeType =
            ('mimeType' in inline && inline.mimeType) ||
            ('mime_type' in inline && inline.mime_type) ||
            'image/png';
          return {
            buffer: Buffer.from(base64, 'base64'),
            mimeType,
            caption,
          };
        }
      }

      throw new GeminiApiError(
        `Gemini Image (${modelName}) respondió 200 pero sin datos de imagen en candidates`,
        502,
        modelName,
      );
    }

    throw new GeminiApiError(
      `Gemini Image (${modelName}) agotó reintentos`,
      503,
      modelName,
    );
  }

  private async callImagenPredict(
    modelName: string,
    input: GenerateImageInput,
  ): Promise<{ buffer: Buffer; mimeType: string; caption?: string }> {
    const url = `${this.baseUrl}/v1beta/models/${encodeURIComponent(modelName)}:predict`;
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const body = {
        instances: [{ prompt: input.prompt }],
        parameters: {
          sampleCount: 1,
          aspectRatio: input.aspectRatio,
          outputOptions: {
            mimeType: 'image/png',
          },
        },
      };

      let res: Response;
      try {
        res = await this.fetchWithTimeout(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey,
          },
          body: JSON.stringify(body),
        });
      } catch (err) {
        if (attempt < maxAttempts) {
          await this.sleepImpl(1200 * attempt);
          continue;
        }
        throw this.wrapNetworkError(err, modelName);
      }

      if ((res.status === 429 || res.status === 503) && attempt < maxAttempts) {
        await this.sleepImpl(1500 * attempt);
        continue;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new GeminiApiError(
          `Imagen (${modelName}) HTTP ${res.status}: ${errText.slice(0, 300)}`,
          res.status,
          modelName,
        );
      }

      const data = (await res.json()) as {
        predictions?: Array<{
          bytesBase64Encoded?: string;
          mimeType?: string;
        }>;
      };

      const pred = data.predictions?.[0];
      if (!pred?.bytesBase64Encoded) {
        throw new GeminiApiError(
          `Imagen (${modelName}) respondió 200 pero sin bytesBase64Encoded`,
          502,
          modelName,
        );
      }

      return {
        buffer: Buffer.from(pred.bytesBase64Encoded, 'base64'),
        mimeType: pred.mimeType || 'image/png',
      };
    }

    throw new GeminiApiError(`Imagen (${modelName}) agotó reintentos`, 503, modelName);
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;
      return await this.fetchImpl(url, { ...init, signal });
    } finally {
      clearTimeout(timer);
    }
  }

  private wrapNetworkError(err: unknown, modelName: string): GeminiApiError {
    if (err instanceof Error && err.name === 'AbortError') {
      return new GeminiApiError(
        `Timeout de ${this.timeoutMs}ms llamando a ${modelName}`,
        504,
        modelName,
      );
    }
    const msg = err instanceof Error ? err.message : String(err);
    return new GeminiApiError(
      `Error de red llamando a ${modelName}: ${msg}`,
      503,
      modelName,
    );
  }
}
