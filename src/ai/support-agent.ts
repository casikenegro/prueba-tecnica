import type {
  GeminiClient,
  GeminiContent,
  GeminiFunctionDeclaration,
  GeminiPart,
} from './gemini-client.js';
import type { WebContextLoader } from '../web/context-loader.js';

export interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

export interface SupportAnswer {
  reply: string;
  model: string;
  toolsUsed: string[];
  sourceUrl: string;
}

const MAX_TOOL_ROUNDS = 5;

export const WEB_CONTEXT_TOOL_DECLARATIONS: GeminiFunctionDeclaration[] = [
  {
    name: 'list_source_sections',
    description:
      'Lista todas las secciones disponibles en la página web fuente configurada (con sus IDs y títulos).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'search_web_context',
    description:
      'Busca fragmentos relevantes dentro del texto limpio de la página web fuente. Úsala SIEMPRE antes de responder preguntas específicas o antes de afirmar que un dato no existe.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: {
          type: 'STRING',
          description:
            'Palabras clave o términos relevantes en el idioma de la página fuente.',
        },
        limit: {
          type: 'INTEGER',
          description: 'Número máximo de resultados (1 a 8, por defecto 4).',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'read_section',
    description:
      'Lee el contenido completo limpio de una sección específica usando su section_id o título.',
    parameters: {
      type: 'OBJECT',
      properties: {
        section_id: {
          type: 'STRING',
          description: 'ID o título exacto de la sección a leer.',
        },
      },
      required: ['section_id'],
    },
  },
];

export function buildSupportSystemPrompt(overview: string): string {
  return [
    'Eres un asistente de soporte técnico e informativo especializado EXCLUSIVAMENTE en el contenido de la página web fuente indicada abajo.',
    '',
    'REGLAS ESTRICTAS DE VERACIDAD (OBLIGATORIAS):',
    '1. Responde ÚNICAMENTE con información que esté respaldada por el texto de la página web fuente (en el resumen inicial o devuelta por tus herramientas).',
    '2. PROHIBIDO usar conocimiento externo, suponer datos, completar fechas/nombres que no aparezcan en la fuente o responder sobre temas ajenos a la página.',
    '3. Ante cualquier pregunta concreta o de seguimiento, utiliza las herramientas `search_web_context`, `list_source_sections` o `read_section` para verificar el dato exacto en la fuente antes de responder.',
    '4. Si después de buscar en la fuente el dato NO está presente o la pregunta trata de un tema fuera del alcance de la página, indícalo con total claridad diciendo algo como: "No encontré esa información en la fuente web configurada." y menciona brevemente sobre qué trata la fuente disponible.',
    '5. Mantén coherencia con el historial de conversación del usuario (por ejemplo, referencias como "profundiza en eso", "¿y en qué año ocurrió?", "dame ejemplos del punto anterior").',
    '6. Responde de forma clara, concisa y estructurada en español (salvo que el usuario escriba en otro idioma), citando el nombre de la sección de la fuente cuando ayude a la claridad.',
    '',
    '--- RESUMEN DE LA FUENTE WEB ACTUAL ---',
    overview,
  ].join('\n');
}

export class SupportAgent {
  private readonly gemini: Pick<GeminiClient, 'generateChat'>;
  private readonly webLoader: WebContextLoader;

  constructor(
    gemini: Pick<GeminiClient, 'generateChat'>,
    webLoader: WebContextLoader,
    private readonly answerTimeoutMs?: number,
  ) {
    this.gemini = gemini;
    this.webLoader = webLoader;
  }

  async answer(params: {
    question: string;
    history: ChatTurn[];
    sourceUrl?: string;
  }): Promise<SupportAnswer> {
    const signal = this.answerTimeoutMs ? AbortSignal.timeout(this.answerTimeoutMs) : undefined;
    const sourceUrl = params.sourceUrl?.trim() || this.webLoader.getDefaultUrl();
    const overview = await this.webLoader.getOverview(sourceUrl);
    const systemInstruction = buildSupportSystemPrompt(overview);

    const contents: GeminiContent[] = [
      ...params.history.map((turn) => ({
        role: turn.role,
        parts: [{ text: turn.text }],
      })),
      {
        role: 'user',
        parts: [{ text: params.question }],
      },
    ];

    const toolsUsed: string[] = [];
    let lastModel = '';

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const response = await this.gemini.generateChat({
        systemInstruction,
        contents: [...contents],
        tools: WEB_CONTEXT_TOOL_DECLARATIONS,
        temperature: 0.1,
        signal,
      });
      lastModel = response.model;

      if (response.functionCalls.length === 0) {
        const finalReply =
          response.text ||
          'No encontré esa información en la fuente web configurada.';
        return {
          reply: finalReply,
          model: lastModel,
          toolsUsed,
          sourceUrl,
        };
      }

      // Preservar las partes originales del modelo (incluyendo functionCall y thoughtSignature si existiera)
      contents.push({
        role: 'model',
        parts: response.parts,
      });

      const toolResponseParts: GeminiPart[] = [];
      for (const call of response.functionCalls) {
        toolsUsed.push(call.name);
        const toolResult = await this.executeTool(call.name, call.args, sourceUrl);
        toolResponseParts.push({
          functionResponse: {
            name: call.name,
            response: toolResult,
          },
        });
      }

      contents.push({
        role: 'user',
        parts: toolResponseParts,
      });
    }

    // Ronda final sin herramientas para garantizar una respuesta textual limpia si agotó iteraciones
    const finalTurn = await this.gemini.generateChat({
      systemInstruction,
      contents,
      temperature: 0.1,
      signal,
    });

    return {
      reply:
        finalTurn.text ||
        'No pude consolidar una respuesta basada en la fuente web configurada. Intenta reformular tu pregunta.',
      model: finalTurn.model || lastModel,
      toolsUsed,
      sourceUrl,
    };
  }

  private async executeTool(
    name: string,
    args: Record<string, unknown>,
    sourceUrl: string,
  ): Promise<Record<string, unknown>> {
    try {
      switch (name) {
        case 'list_source_sections': {
          return await this.webLoader.listSections(sourceUrl);
        }
        case 'search_web_context': {
          const query = typeof args.query === 'string' ? args.query : '';
          const limit =
            typeof args.limit === 'number' && Number.isFinite(args.limit)
              ? args.limit
              : 4;
          return await this.webLoader.search(query, limit, sourceUrl);
        }
        case 'read_section': {
          const sectionId =
            typeof args.section_id === 'string' ? args.section_id : '';
          return await this.webLoader.getSection(sectionId, sourceUrl);
        }
        default:
          return { error: `Herramienta desconocida: ${name}` };
      }
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
