import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { GeminiClient, type AspectRatio } from '../src/ai/gemini-client.js';
import { readImageDimensions } from '../src/images/image-dimensions.js';
import { generatePromoCampaign } from '../src/images/image-generator.js';

function makeMinimalPng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  // PNG signature
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length + type
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

describe('Image Generator (1:1, 16:9, 9:16)', () => {
  it('detecta dimensiones desde encabezados PNG sin dependencias nativas', () => {
    const png = makeMinimalPng(1344, 768);
    expect(readImageDimensions(png)).toEqual({ width: 1344, height: 768 });
  });

  it('genera los tres formatos promocionales y escribe manifest.json', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'promo-test-'));
    try {
      const dimsByRatio: Record<AspectRatio, [number, number]> = {
        '1:1': [1024, 1024],
        '16:9': [1344, 768],
        '9:16': [768, 1344],
      };

      const mockClient = {
        generateImage: vi.fn(async ({ aspectRatio }: { aspectRatio: AspectRatio }) => {
          const [w, h] = dimsByRatio[aspectRatio];
          return {
            buffer: makeMinimalPng(w, h),
            mimeType: 'image/png',
            model: 'gemini-2.5-flash-image',
            aspectRatio,
            durationMs: 120,
          };
        }),
      };

      const manifest = await generatePromoCampaign({
        client: mockClient,
        outputDir: tmpDir,
      });

      expect(manifest.pieces).toHaveLength(3);
      expect(manifest.failures).toHaveLength(0);
      expect(manifest.pieces.map((p) => p.aspectRatio)).toEqual(['1:1', '16:9', '9:16']);
      expect(manifest.pieces[0]!.dimensions).toEqual({ width: 1024, height: 1024 });
      expect(manifest.pieces[1]!.dimensions).toEqual({ width: 1344, height: 768 });
      expect(manifest.pieces[2]!.dimensions).toEqual({ width: 768, height: 1344 });

      const savedManifest = JSON.parse(
        await readFile(path.join(tmpDir, 'manifest.json'), 'utf8'),
      );
      expect(savedManifest.pieces).toHaveLength(3);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('hace fallback de Gemini Image (:generateContent) a Imagen (:predict) si el primer modelo no está disponible', async () => {
    const pngBase64 = makeMinimalPng(1024, 1024).toString('base64');
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes(':predict')) {
        return new Response(
          JSON.stringify({
            predictions: [
              { bytesBase64Encoded: pngBase64, mimeType: 'image/png' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Model not found', { status: 404 });
    });

    const client = new GeminiClient({
      apiKey: 'test-key',
      imageModel: 'gemini-2.5-flash-image',
      fetchImpl: fetchMock as unknown as typeof fetch,
      sleepImpl: async () => undefined,
    });

    const result = await client.generateImage({
      prompt: 'Foto editorial de café',
      aspectRatio: '1:1',
    });

    expect(result.model).toBe('imagen-4.0-generate-001');
    expect(result.mimeType).toBe('image/png');
    expect(readImageDimensions(result.buffer)).toEqual({ width: 1024, height: 1024 });
  });
});
