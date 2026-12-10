import { expect, it, vi } from 'vitest';
import { FluxClient } from '../src/ai/flux-client.js';

it('envía las dimensiones verticales y decodifica la imagen de Workers AI', async () => {
  const png = Buffer.alloc(24);
  png.writeUInt32BE(0x89504e47, 0);
  png.writeUInt32BE(576, 16);
  png.writeUInt32BE(1024, 20);
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    success: true,
    result: { image: png.toString('base64') },
  }));
  const client = new FluxClient('account', 'test-token', request);

  const image = await client.generateImage({ prompt: 'Café', aspectRatio: '9:16' });

  const [url, init] = request.mock.calls[0]!;
  expect(url).toContain('/accounts/account/ai/run/@cf/black-forest-labs/flux-2-klein-4b');
  expect(init?.headers).toEqual({ Authorization: 'Bearer test-token' });
  const body = init?.body as FormData;
  expect(body.get('prompt')).toBe('Café');
  expect(body.get('width')).toBe('576');
  expect(body.get('height')).toBe('1024');
  expect(image).toMatchObject({ buffer: png, mimeType: 'image/png', aspectRatio: '9:16' });
});
