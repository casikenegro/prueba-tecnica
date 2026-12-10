import { readImageDimensions } from '../images/image-dimensions.js';
import type { AspectRatio, GeneratedImageResult, GenerateImageInput } from './gemini-client.js';

const MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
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
  ) {}

  async generateImage(input: GenerateImageInput): Promise<GeneratedImageResult> {
    const startedAt = Date.now();
    const [width, height] = SIZES[input.aspectRatio];
    const body = new FormData();
    body.set('prompt', input.prompt);
    body.set('width', String(width));
    body.set('height', String(height));
    const baseUrl = 'https://api.cloudflare.com/client/v4/accounts';
    const response = await this.request(
      `${baseUrl}/${encodeURIComponent(this.accountId)}/ai/run/${MODEL}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiToken}` },
        body,
        signal: AbortSignal.timeout(90_000),
      },
    );
    if (!response.ok) {
      throw new Error(`Cloudflare Workers AI devolvió HTTP ${response.status} para ${MODEL}.`);
    }
    const payload = await response.json() as { success?: boolean; result?: { image?: unknown } };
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
}
