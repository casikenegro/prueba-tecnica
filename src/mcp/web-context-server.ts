import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { getTargetWebUrl } from '../config/env.js';
import { WebContextLoader } from '../web/context-loader.js';

/**
 * Servidor MCP (Model Context Protocol) por stdio.
 * Expone el mismo motor de limpieza y consulta de contexto web que usa el bot de Telegram,
 * permitiendo conectar cualquier cliente compatible con MCP (Claude Desktop, Cursor, Inspector, etc.).
 */
async function main(): Promise<void> {
  const defaultUrl = getTargetWebUrl();
  const loader = new WebContextLoader({ defaultUrl });

  const server = new McpServer({
    name: 'web-context-support-mcp',
    version: '1.0.0',
  });

  server.tool(
    'list_source_sections',
    'Lista las secciones limpias extraídas de la página web configurada.',
    {
      url: z
        .string()
        .url()
        .optional()
        .describe('URL pública opcional (por defecto TARGET_WEB_URL).'),
    },
    async ({ url }) => {
      const result = await loader.listSections(url);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  server.tool(
    'search_web_context',
    'Busca fragmentos relevantes en el contenido limpio de la página web fuente.',
    {
      query: z.string().min(1).describe('Consulta o palabras clave a buscar.'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(8)
        .optional()
        .describe('Máximo de coincidencias a devolver (default 4).'),
      url: z.string().url().optional().describe('URL pública opcional.'),
    },
    async ({ query, limit, url }) => {
      const result = await loader.search(query, limit ?? 4, url);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  server.tool(
    'read_section',
    'Lee el contenido completo limpio de una sección de la página fuente por su ID o título.',
    {
      section_id: z.string().min(1).describe('ID o título de la sección.'),
      url: z.string().url().optional().describe('URL pública opcional.'),
    },
    async ({ section_id, url }) => {
      const result = await loader.getSection(section_id, url);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[MCP] web-context-support-mcp activo (fuente: ${defaultUrl})`);
}

main().catch((err) => {
  console.error('[MCP] Error fatal:', err);
  process.exit(1);
});
