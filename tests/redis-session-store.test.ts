import { expect, it, vi } from 'vitest';
import { RedisSessionStore } from '../src/bot/redis-session-store.js';

it('lee una sesión con una consulta y escribe turnos con TTL en una operación atómica', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ result: JSON.stringify({ sourceUrl: 'https://example.org', history: [] }) }))
    .mockResolvedValueOnce(Response.json({ result: 'OK' }));
  const store = new RedisSessionStore('https://example.test', 'test-token', 'bot', 60_000, 3, request);
  expect(await store.getConversation('7')).toEqual({ sourceUrl: 'https://example.org', history: [] });
  await store.appendTurn('7', 'Pregunta', 'Respuesta');
  const bodies = request.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
  expect(bodies[0]).toEqual(['GET', 'prueba-tecnica:bot:session:7']);
  expect(bodies[1]).toEqual([
    'EVAL', expect.stringContaining('PSETEX'), '1', 'prueba-tecnica:bot:session:7',
    'append', '60000', '6', 'Pregunta', 'Respuesta',
  ]);
});
