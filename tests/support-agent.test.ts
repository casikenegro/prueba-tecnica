import { describe, expect, it, vi } from 'vitest';
import { GeminiClient, type GenerateChatInput } from '../src/ai/gemini-client.js';
import { SupportAgent } from '../src/ai/support-agent.js';
import { WebContextLoader } from '../src/web/context-loader.js';

const MOCK_HTML = `
<html><body><main>
  <h1>Inteligencia artificial</h1>
  <p>La inteligencia artificial estudia sistemas computacionales capaces de resolver tareas complejas.</p>
  <h2>Historia</h2>
  <p>El término fue acuñado en 1956 por John McCarthy en la Conferencia de Dartmouth.</p>
</main></body></html>
`;

describe('SupportAgent + Structured Tool Calling', () => {
  it('ejecuta tool calling sobre la fuente web y conserva el historial de conversación', async () => {
    const webLoader = new WebContextLoader({
      defaultUrl: 'https://example.com/ia',
      fetchImpl: (async () => new Response(MOCK_HTML, { status: 200 })) as unknown as typeof fetch,
    });

    const chatCalls: GenerateChatInput[] = [];
    const mockGemini = {
      generateChat: vi.fn(async (input: GenerateChatInput) => {
        chatCalls.push(input);
        if (chatCalls.length === 1) {
          return {
            text: '',
            model: 'gemini-2.5-flash',
            functionCalls: [
              { name: 'search_web_context', args: { query: 'John McCarthy 1956' } },
            ],
            parts: [
              {
                functionCall: {
                  name: 'search_web_context',
                  args: { query: 'John McCarthy 1956' },
                },
              },
            ],
          };
        }
        return {
          text: 'Según la sección Historia, John McCarthy acuñó el término en 1956 en la Conferencia de Dartmouth.',
          model: 'gemini-2.5-flash',
          functionCalls: [],
          parts: [
            {
              text: 'Según la sección Historia, John McCarthy acuñó el término en 1956 en la Conferencia de Dartmouth.',
            },
          ],
        };
      }),
    };

    const agent = new SupportAgent(mockGemini, webLoader);
    const result = await agent.answer({
      question: '¿Y quién acuñó el término?',
      history: [
        { role: 'user', text: '¿De qué trata esta página?' },
        { role: 'model', text: 'Trata sobre inteligencia artificial.' },
      ],
    });

    expect(result.toolsUsed).toEqual(['search_web_context']);
    expect(result.reply).toContain('John McCarthy');
    expect(result.reply).toContain('1956');

    // Verificar que recibió el historial previo + pregunta actual
    expect(chatCalls[0]!.contents).toHaveLength(3);
    // Verificar que la segunda ronda incluyó functionResponse con el fragmento de la web
    const secondCallLastMsg = chatCalls[1]!.contents.at(-1);
    const fnResp = secondCallLastMsg?.parts[0]?.functionResponse;
    expect(fnResp?.name).toBe('search_web_context');
    expect(JSON.stringify(fnResp?.response)).toContain('Dartmouth');
  });

  it('reintenta y hace fallback al siguiente modelo ante errores 503 de Gemini', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('gemini-2.5-flash:')) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: 'Respuesta desde modelo fallback.' }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const client = new GeminiClient({
      apiKey: 'test-key',
      chatModel: 'gemini-2.5-flash',
      fetchImpl: fetchMock as unknown as typeof fetch,
      sleepImpl: async () => undefined,
    });

    const res = await client.generateChat({
      systemInstruction: 'Test',
      contents: [{ role: 'user', parts: [{ text: 'Hola' }] }],
    });

    expect(res.model).toBe('gemini-2.5-flash-lite');
    expect(res.text).toBe('Respuesta desde modelo fallback.');
  });
});
