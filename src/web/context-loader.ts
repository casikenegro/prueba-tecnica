import * as cheerio from 'cheerio';

export interface WebSection {
  id: string;
  title: string;
  content: string;
  charCount: number;
}

export interface WebDocument {
  url: string;
  title: string;
  fetchedAt: string;
  totalChars: number;
  sections: WebSection[];
}

export interface WebSearchHit {
  sectionId: string;
  sectionTitle: string;
  score: number;
  snippet: string;
}

export interface WebContextLoaderOptions {
  defaultUrl: string;
  cacheTtlMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const SKIP_SECTION_TITLES = new Set([
  'vease tambien',
  'referencias',
  'bibliografia',
  'enlaces externos',
  'notas',
  'see also',
  'references',
  'external links',
  'further reading',
  'navigation menu',
]);

const STOPWORDS = new Set([
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'de',
  'del',
  'al',
  'a',
  'en',
  'con',
  'por',
  'para',
  'que',
  'es',
  'son',
  'como',
  'cual',
  'cuales',
  'quien',
  'quienes',
  'cuando',
  'donde',
  'sobre',
  'entre',
  'mas',
  'pero',
  'sus',
  'su',
  'se',
  'lo',
  'le',
  'les',
  'y',
  'o',
  'the',
  'is',
  'are',
  'of',
  'to',
  'in',
  'and',
  'or',
  'for',
  'what',
  'who',
  'when',
  'where',
  'how',
]);

export function normalizeText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugifySection(title: string, index: number): string {
  const base = normalizeText(title).replace(/\s+/g, '-').slice(0, 48);
  return base ? `${index}-${base}` : `seccion-${index}`;
}

function cleanTextFragment(raw: string): string {
  return raw
    .replace(/\[editar\]/gi, '')
    .replace(/\[\d+\]/g, '')
    .replace(/\[cita requerida\]/gi, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extrae y limpia el contenido semántico de un documento HTML en secciones manejables.
 */
export function extractWebDocumentFromHtml(
  html: string,
  url: string,
): WebDocument {
  const $ = cheerio.load(html);

  const pageTitle =
    cleanTextFragment($('h1#firstHeading').first().text()) ||
    cleanTextFragment($('h1').first().text()) ||
    cleanTextFragment($('title').first().text()) ||
    url;

  // Eliminar ruido estructural, navegación, scripts, referencias y cajas auxiliares
  $(
    [
      'script',
      'style',
      'noscript',
      'svg',
      'iframe',
      'nav',
      'header',
      'footer',
      'aside',
      'form',
      'button',
      '.mw-editsection',
      '.reference',
      '.reflist',
      '.references',
      '.navbox',
      '.vertical-navbox',
      '.sistersitebox',
      '.hatnote',
      '.mw-jump-link',
      '.noprint',
      '.toc',
      '#toc',
      '.mw-empty-elt',
      'table.metadata',
      'table.ambox',
      'table.infobox',
      'sup',
    ].join(', '),
  ).remove();

  const root =
    $('#mw-content-text .mw-parser-output').first().length > 0
      ? $('#mw-content-text .mw-parser-output').first()
      : $('main').first().length > 0
        ? $('main').first()
        : $('article').first().length > 0
          ? $('article').first()
          : $('body').first();

  const sections: WebSection[] = [];
  let currentTitle = 'Introducción';
  let currentChunks: string[] = [];
  let skipCurrent = false;

  const flushSection = () => {
    if (skipCurrent) return;
    const text = cleanTextFragment(currentChunks.join('\n\n'));
    if (text.length < 30) return;
    sections.push({
      id: slugifySection(currentTitle, sections.length + 1),
      title: currentTitle,
      content: text,
      charCount: text.length,
    });
  };

  root.find('h2, h3, p, ul, ol, blockquote').each((_, el) => {
    const tag = el.tagName?.toLowerCase();
    if (!tag) return;

    // Evitar duplicar listas o párrafos anidados dentro de otros bloques ya recorridos
    if (
      (tag === 'p' || tag === 'ul' || tag === 'ol') &&
      $(el).parents('ul, ol, blockquote').length > 0
    ) {
      return;
    }

    if (tag === 'h2' || tag === 'h3') {
      flushSection();
      const headingText = cleanTextFragment($(el).text());
      currentTitle = headingText || 'Sección';
      currentChunks = [];
      skipCurrent = SKIP_SECTION_TITLES.has(normalizeText(currentTitle));
      return;
    }

    if (skipCurrent) return;

    if (tag === 'ul' || tag === 'ol') {
      const items = $(el)
        .children('li')
        .map((__, li) => cleanTextFragment($(li).text()))
        .get()
        .filter((line) => line.length > 0);
      if (items.length > 0) {
        currentChunks.push(items.map((item) => `• ${item}`).join('\n'));
      }
      return;
    }

    const text = cleanTextFragment($(el).text());
    if (text.length > 0) {
      currentChunks.push(text);
    }
  });

  flushSection();

  // Fallback si la página no tenía estructura estándar de párrafos
  if (sections.length === 0) {
    const fallbackText = cleanTextFragment(root.text());
    if (fallbackText.length > 0) {
      sections.push({
        id: '1-contenido',
        title: 'Contenido principal',
        content: fallbackText,
        charCount: fallbackText.length,
      });
    }
  }

  const totalChars = sections.reduce((sum, s) => sum + s.charCount, 0);

  return {
    url,
    title: pageTitle,
    fetchedAt: new Date().toISOString(),
    totalChars,
    sections,
  };
}

function buildFocusedSnippet(
  content: string,
  tokens: string[],
  maxLength = 700,
): string {
  if (content.length <= maxLength) return content;

  const normalized = normalizeText(content);
  let bestIndex = 0;
  for (const token of tokens) {
    const idx = normalized.indexOf(token);
    if (idx !== -1) {
      bestIndex = Math.max(0, idx - 140);
      break;
    }
  }

  // Ajustar al inicio de párrafo/palabra aproximado en el texto original
  const ratio = bestIndex / Math.max(1, normalized.length);
  const approxStart = Math.max(0, Math.floor(ratio * content.length) - 80);
  const start = approxStart > 0 ? content.indexOf(' ', approxStart) + 1 : 0;
  const safeStart = start > 0 && start < content.length ? start : 0;
  const end = Math.min(content.length, safeStart + maxLength);
  const prefix = safeStart > 0 ? '…' : '';
  const suffix = end < content.length ? '…' : '';
  return `${prefix}${content.slice(safeStart, end).trim()}${suffix}`;
}

export class WebContextLoader {
  private readonly defaultUrl: string;
  private readonly cacheTtlMs: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly cache = new Map<string, { doc: WebDocument; expiresAt: number }>();
  private readonly pending = new Map<string, Promise<WebDocument>>();

  constructor(options: WebContextLoaderOptions) {
    this.defaultUrl = options.defaultUrl;
    this.cacheTtlMs = options.cacheTtlMs ?? 30 * 60_000;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  getDefaultUrl(): string {
    return this.defaultUrl;
  }

  clearCache(url?: string): void {
    if (url) {
      this.cache.delete(url);
    } else {
      this.cache.clear();
    }
  }

  async load(url = this.defaultUrl, forceRefresh = false): Promise<WebDocument> {
    const targetUrl = url.trim() || this.defaultUrl;
    const now = Date.now();
    const cached = this.cache.get(targetUrl);

    if (!forceRefresh && cached && cached.expiresAt > now) {
      return cached.doc;
    }

    const existing = this.pending.get(targetUrl);
    if (existing) return existing;
    const download = this.download(targetUrl);
    this.pending.set(targetUrl, download);
    try {
      return await download;
    } finally {
      this.pending.delete(targetUrl);
    }
  }

  private async download(targetUrl: string): Promise<WebDocument> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(targetUrl, {
        method: 'GET',
        headers: {
          'User-Agent':
            'SupportContextBot/1.0 (+https://github.com/ai-support-bot; Node.js)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.5',
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(
          `No se pudo descargar la web (${targetUrl}): HTTP ${response.status} ${response.statusText}`,
        );
      }

      const html = await response.text();
      const doc = extractWebDocumentFromHtml(html, targetUrl);
      if (doc.sections.length === 0) {
        throw new Error(`La página ${targetUrl} no contiene texto extraíble.`);
      }

      this.cache.set(targetUrl, {
        doc,
        expiresAt: Date.now() + this.cacheTtlMs,
      });

      return doc;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(
          `Timeout de ${this.timeoutMs}ms al cargar la página fuente (${targetUrl}).`,
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async listSections(url = this.defaultUrl): Promise<{
    title: string;
    url: string;
    fetchedAt: string;
    totalChars: number;
    sections: Array<{ id: string; title: string; charCount: number }>;
  }> {
    const doc = await this.load(url);
    return {
      title: doc.title,
      url: doc.url,
      fetchedAt: doc.fetchedAt,
      totalChars: doc.totalChars,
      sections: doc.sections.map((s) => ({
        id: s.id,
        title: s.title,
        charCount: s.charCount,
      })),
    };
  }

  async search(
    query: string,
    limit = 4,
    url = this.defaultUrl,
  ): Promise<{ query: string; sourceTitle: string; hits: WebSearchHit[] }> {
    const doc = await this.load(url);
    const normalizedQuery = normalizeText(query);
    const rawTokens = normalizedQuery.split(' ').filter((t) => t.length >= 2);
    const tokens = rawTokens.filter((t) => !STOPWORDS.has(t));
    const effectiveTokens = tokens.length > 0 ? tokens : rawTokens;

    if (effectiveTokens.length === 0) {
      return { query, sourceTitle: doc.title, hits: [] };
    }

    const scored: WebSearchHit[] = [];

    for (const section of doc.sections) {
      const normTitle = normalizeText(section.title);
      const normContent = normalizeText(section.content);
      let score = 0;

      if (normalizedQuery.length >= 4 && normTitle.includes(normalizedQuery)) {
        score += 12;
      }
      if (normalizedQuery.length >= 4 && normContent.includes(normalizedQuery)) {
        score += 8;
      }

      let matchedDistinct = 0;
      for (const token of effectiveTokens) {
        const inTitle = normTitle.includes(token);
        const contentMatches = normContent.split(token).length - 1;
        if (inTitle) score += 5;
        if (contentMatches > 0) {
          score += Math.min(contentMatches, 6) * 2;
        }
        if (inTitle || contentMatches > 0) {
          matchedDistinct += 1;
        }
      }

      if (score > 0) {
        // Bonificación por cobertura de términos de la consulta
        const coverage = matchedDistinct / effectiveTokens.length;
        score = Math.round((score + coverage * 4) * 10) / 10;

        scored.push({
          sectionId: section.id,
          sectionTitle: section.title,
          score,
          snippet: buildFocusedSnippet(section.content, effectiveTokens),
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const clampedLimit = Math.max(1, Math.min(limit, 8));

    return {
      query,
      sourceTitle: doc.title,
      hits: scored.slice(0, clampedLimit),
    };
  }

  async getSection(
    sectionIdOrTitle: string,
    url = this.defaultUrl,
    maxChars = 4500,
  ): Promise<{
    found: boolean;
    section?: {
      id: string;
      title: string;
      content: string;
      truncated: boolean;
    };
    availableIds?: string[];
  }> {
    const doc = await this.load(url);
    const target = normalizeText(sectionIdOrTitle);

    const exact = doc.sections.find(
      (s) =>
        s.id.toLowerCase() === sectionIdOrTitle.trim().toLowerCase() ||
        normalizeText(s.title) === target,
    );

    const fuzzy =
      exact ??
      doc.sections.find(
        (s) =>
          s.id.toLowerCase().includes(target) ||
          normalizeText(s.title).includes(target),
      );

    if (!fuzzy) {
      return {
        found: false,
        availableIds: doc.sections.map((s) => `${s.id} (${s.title})`),
      };
    }

    const truncated = fuzzy.content.length > maxChars;
    return {
      found: true,
      section: {
        id: fuzzy.id,
        title: fuzzy.title,
        content: truncated
          ? `${fuzzy.content.slice(0, maxChars).trim()}…`
          : fuzzy.content,
        truncated,
      },
    };
  }

  async getOverview(url = this.defaultUrl, introMaxChars = 2200): Promise<string> {
    const doc = await this.load(url);
    const intro = doc.sections[0]?.content.slice(0, introMaxChars) ?? '';
    const sectionList = doc.sections
      .map((s) => `- ${s.id}: ${s.title} (${s.charCount} chars)`)
      .join('\n');

    return [
      `Título de la fuente: ${doc.title}`,
      `URL: ${doc.url}`,
      `Secciones disponibles (${doc.sections.length}):`,
      sectionList,
      '',
      'Extracto inicial (Introducción):',
      intro,
    ].join('\n');
  }
}
