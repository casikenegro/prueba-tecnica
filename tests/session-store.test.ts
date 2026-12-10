import { describe, expect, it } from 'vitest';
import { InMemorySessionStore } from '../src/bot/session-store.js';

describe('InMemorySessionStore', () => {
  it('mantiene historiales independientes por usuario y recorta según maxTurns', () => {
    const store = new InMemorySessionStore({ maxTurns: 2 });

    store.appendTurn('user-1', 'Hola', 'Hola 1');
    store.appendTurn('user-1', 'Pregunta 2', 'Respuesta 2');
    store.appendTurn('user-1', 'Pregunta 3', 'Respuesta 3');
    store.appendTurn('user-2', 'Otra charla', 'Respuesta usuario 2');

    const h1 = store.getHistory('user-1');
    const h2 = store.getHistory('user-2');

    expect(h1).toHaveLength(4); // 2 turnos = 4 mensajes
    expect(h1[0]!.text).toBe('Pregunta 2');
    expect(h1[3]!.text).toBe('Respuesta 3');

    expect(h2).toHaveLength(2);
    expect(h2[0]!.text).toBe('Otra charla');
  });

  it('expira sesiones inactivas al superar el TTL', () => {
    let now = 1_000;
    const store = new InMemorySessionStore({
      ttlMs: 5_000,
      nowImpl: () => now,
    });

    store.appendTurn('u1', 'Hola', 'Respuesta');
    expect(store.getHistory('u1')).toHaveLength(2);

    now += 6_000;
    expect(store.getHistory('u1')).toHaveLength(0);
  });

  it('reinicia el historial al cambiar la fuente y lo preserva al limpiar', () => {
    const store = new InMemorySessionStore();
    store.appendTurn('u1', 'Pregunta 1', 'Respuesta 1');
    store.setSourceUrl('u1', 'https://example.com/docs');

    expect(store.getHistory('u1')).toHaveLength(0);
    expect(store.getSourceUrl('u1')).toBe('https://example.com/docs');

    store.appendTurn('u1', 'Pregunta 2', 'Respuesta 2');
    store.clear('u1');
    expect(store.getHistory('u1')).toHaveLength(0);
    expect(store.getSourceUrl('u1')).toBe('https://example.com/docs');
  });
});
