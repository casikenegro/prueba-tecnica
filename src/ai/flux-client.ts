import { readImageDimensions } from '../images/image-dimensions.js';
import type { AspectRatio, GeneratedImageResult, GenerateImageInput } from './gemini-client.js';
import { setTimeout as delay } from 'node:timers/promises';

const MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);
const SIZES: Record<AspectRatio, [number, number]> = {
  '1:1': [1024, 1024],
  '16:9': [1024, 576],
  '9:16': [576, 1024],
};

export class FluxClient {
  constructor(
    private readonly accountId: string,
    private readonly apiToken: string,
    private readonly request: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<unknown> = delay,
  ) {}

  async generateImage(input: GenerateImageInput): Promise<GeneratedImageResult> {
    const startedAt = Date.now();
    const [width, height] = SIZES[input.aspectRatio];
    const body = new FormData();
    body.set('prompt', input.prompt);
    body.set('width', String(width));
    body.set('height', String(height));
    const baseUrl = 'https://api.cloudflare.com/client/v4/accounts';
    const requestUrl = `${baseUrl}/${encodeURIComponent(this.accountId)}/ai/run/${MODEL}`;
    const requestOptions: RequestInit = {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiToken}` },
      body,
      signal: AbortSignal.timeout(90_000),
    };
    const payload = await this.run(requestUrl, requestOptions);
    if (!payload.success || typeof payload.result?.image !== 'string') {
      throw new Error('Cloudflare Workers AI no devolvió una imagen.');
    }
    const buffer = Buffer.from(payload.result.image, 'base64');
    const dimensions = readImageDimensions(buffer);
    if (!dimensions || dimensions.width * height !== dimensions.height * width) {
      throw new Error(`FLUX no devolvió una imagen válida en formato ${input.aspectRatio}.`);
    }
    const mimeType = buffer[0] === 0x89 ? 'image/png'
      : buffer.toString('ascii', 0, 4) === 'RIFF' ? 'image/webp' : 'image/jpeg';
    return { buffer, mimeType, model: MODEL, aspectRatio: input.aspectRatio, durationMs: Date.now() - startedAt };
  }

  private async run(url: string, init: RequestInit): Promise<{ success?: boolean; result?: { image?: unknown } }> {
    for (let attempt = 1; ; attempt++) {
      const response = await this.request(url, init);
      if (response.ok) return await response.json();

      const payload = await response.json().catch(() => null) as { errors?: Array<{ code?: number }> } | null;
      const codes = payload?.errors?.map(error => error.code).filter(Number.isInteger) ?? [];
      const retryAfter = response.headers.get('Retry-After');
      const waitMs = retryAfter === null ? 750 * attempt : Number(retryAfter) * 1000;
      if (attempt >= 3 || !RETRYABLE_STATUS.has(response.status) || !Number.isFinite(waitMs) || waitMs > 5_000) {
        const ray = response.headers.get('cf-ray');
        throw new Error(`Cloudflare Workers AI HTTP ${response.status} para ${MODEL}` +
          (codes.length ? ` (códigos: ${codes.join(', ')})` : '') +
          (ray && /^[\w-]+$/.test(ray) ? ` [CF-Ray: ${ray}]` : ''));
      }
      await this.sleep(Math.max(0, waitMs));
    }
  }
}
