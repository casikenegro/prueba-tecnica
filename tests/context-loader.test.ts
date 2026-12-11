import { describe, expect, it, vi } from 'vitest';
import {
  extractWebDocumentFromHtml,
  WebContextLoader,
} from '../src/web/context-loader.js';

const SAMPLE_WIKI_HTML = `
<!doctype html>
<html lang="es">
  <head>
    <title>Inteligencia artificial - Wikipedia</title>
    <style>.hidden { display: none; }</style>
    <script>console.log('noise');</script>
  </head>
  <body>
    <nav>Menú de navegación</nav>
    <h1 id="firstHeading">Inteligencia artificial</h1>
    <div id="mw-content-text">
      <div class="mw-parser-output">
        <table class="infobox"><tr><td>Caja lateral</td></tr></table>
        <p>La inteligencia artificial (IA) es el campo de la informática dedicado a crear sistemas capaces de realizar tareas asociadas a la inteligencia humana.[1]</p>
        <h2>Historia <span class="mw-editsection">[editar]</span></h2>
        <p>En 1956, John McCarthy acuñó el término inteligencia artificial durante la Conferencia de Dartmouth.[2]</p>
        <p>Alan Turing propuso en 1950 la prueba de Turing para evaluar si una máquina puede exhibir comportamiento inteligente.</p>
        <h2>Aplicaciones</h2>
        <ul>
          <li>Procesamiento de lenguaje natural y asistentes virtuales.</li>
          <li>Visión por computadora para diagnóstico médico.</li>
        </ul>
        <h2>Referencias</h2>
        <p>Lista de citas bibliográficas que debe omitirse.</p>
      </div>
    </div>
    <footer>Pie de página</footer>
  </body>
</html>
`;

describe('WebContextLoader & HTML cleaner', () => {
  it('comparte una descarga concurrente y permite reintentar tras un fallo', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(new Response(SAMPLE_WIKI_HTML));
    const loader = new WebContextLoader({ defaultUrl: 'https://example.org', fetchImpl: request });
    const failures = await Promise.allSettled([loader.load(), loader.load()]);
    expect(failures.map(result => result.status)).toEqual(['rejected', 'rejected']);
    expect(request).toHaveBeenCalledTimes(1);
    const [first, second] = await Promise.all([loader.load(), loader.load()]);
    expect(first).toBe(second);
    expect(await loader.load()).toBe(first);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('limpia ruido HTML, citas numéricas y omite secciones de referencias', () => {
    const doc = extractWebDocumentFromHtml(
      SAMPLE_WIKI_HTML,
      'https://es.wikipedia.org/wiki/Inteligencia_artificial',
    );

    expect(doc.title).toBe('Inteligencia artificial');
    expect(doc.sections.map((s) => s.title)).toEqual([
      'Introducción',
      'Historia',
      'Aplicaciones',
    ]);

    const intro = doc.sections[0]!.content;
    expect(intro).not.toContain('[1]');
    expect(intro).not.toContain('noise');
    expect(intro).not.toContain('Caja lateral');

    const historia = doc.sections[1]!.content;
    expect(historia).toContain('John McCarthy');
    expect(historia).not.toContain('[editar]');
    expect(historia).not.toContain('[2]');
  });

  it('busca por relevancia sin sensibilidad a tildes y devuelve fragmentos', async () => {
    const fetchMock = vi.fn(async () => new Response(SAMPLE_WIKI_HTML, { status: 200 }));
    const loader = new WebContextLoader({
      defaultUrl: 'https://es.wikipedia.org/wiki/Inteligencia_artificial',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const result = await loader.search('Conferencia de Dartmouth McCarthy');
    expect(result.hits.length).toBeGreaterThan(0);
    expect(result.hits[0]!.sectionTitle).toBe('Historia');
    expect(result.hits[0]!.snippet).toContain('1956');

    // Segunda consulta debe usar caché sin repetir fetch
    const section = await loader.getSection('aplicaciones');
    expect(section.found).toBe(true);
    expect(section.section?.content).toContain('diagnóstico médico');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('reporta sección no encontrada con lista de IDs disponibles', async () => {
    const fetchMock = vi.fn(async () => new Response(SAMPLE_WIKI_HTML, { status: 200 }));
    const loader = new WebContextLoader({
      defaultUrl: 'https://es.wikipedia.org/wiki/Inteligencia_artificial',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const missing = await loader.getSection('precio-bitcoin');
    expect(missing.found).toBe(false);
    expect(missing.availableIds?.length).toBe(3);
  });
});
