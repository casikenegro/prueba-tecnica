import { Bot } from 'grammy';
import type { SupportAgent } from '../ai/support-agent.js';
import type { BotConfig } from '../config/env.js';
import type { WebContextLoader } from '../web/context-loader.js';
import type { SessionStore } from './session-store.js';

export interface CreateTelegramBotDeps {
  botConfig: BotConfig;
  agent: SupportAgent;
  webLoader: WebContextLoader;
  sessionStore: SessionStore;
}

const TELEGRAM_MAX_MESSAGE_LENGTH = 4000;

export function splitTelegramMessage(
  text: string,
  maxLength = TELEGRAM_MAX_MESSAGE_LENGTH,
): string[] {
  const trimmed = text.trim();
  if (trimmed.length <= maxLength) return [trimmed];

  const chunks: string[] = [];
  let remaining = trimmed;

  while (remaining.length > maxLength) {
    let cut = remaining.lastIndexOf('\n\n', maxLength);
    if (cut < maxLength * 0.4) {
      cut = remaining.lastIndexOf('\n', maxLength);
    }
    if (cut < maxLength * 0.4) {
      cut = remaining.lastIndexOf(' ', maxLength);
    }
    if (cut <= 0) {
      cut = maxLength;
    }
    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }

  return chunks;
}

export function validatePublicHttpUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error('La URL no tiene un formato válido. Ejemplo: https://es.wikipedia.org/wiki/Inteligencia_artificial');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Solo se permiten URLs públicas con http:// o https://');
  }

  const host = parsed.hostname.toLowerCase();
  const isPrivateHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal');

  if (isPrivateHost) {
    throw new Error('Por seguridad, no se permiten direcciones locales o privadas.');
  }

  return parsed.toString();
}

export function createTelegramBot(deps: CreateTelegramBotDeps): Bot {
  const { botConfig, agent, webLoader, sessionStore } = deps;
  const bot = new Bot(botConfig.telegramBotToken);

  bot.command('start', async (ctx) => {
    const userId = String(ctx.chat.id);
    const activeUrl = (await sessionStore.getSourceUrl(userId)) ?? botConfig.targetWebUrl;
    await ctx.reply(
      [
        '¡Hola! Soy un asistente de soporte basado exclusivamente en contexto web.',
        '',
        `Fuente activa:\n${activeUrl}`,
        '',
        'Puedes hacerme preguntas sobre esta página y seguir el hilo de la conversación. Si un dato no está en la fuente, te lo indicaré claramente.',
        '',
        'Comandos:',
        '/source — Ver la fuente actual y sus secciones (o `/source <url>` para cambiarla)',
        '/reset — Reiniciar tu historial de conversación',
        '/help — Ver ayuda y ejemplos',
      ].join('\n'),
    );
  });

  bot.command('help', async (ctx) => {
    await ctx.reply(
      [
        'Cómo usarme:',
        '1. Escribe cualquier pregunta sobre la página fuente.',
        '2. Puedes hacer preguntas de seguimiento ("¿y qué más dice sobre eso?").',
        '3. Si preguntas algo fuera de la página, responderé que no consta en la fuente.',
        '',
        'Comandos disponibles:',
        '/source — Muestra título y secciones cargadas',
        '/source <url> — Cambia la página pública fuente para tu chat',
        '/reset — Borra tu historial conversacional',
      ].join('\n'),
    );
  });

  bot.command('reset', async (ctx) => {
    const userId = String(ctx.chat.id);
    await sessionStore.clear(userId);
    await ctx.reply('Historial de conversación reiniciado. ¿Qué deseas consultar ahora?');
  });

  bot.command('source', async (ctx) => {
    const userId = String(ctx.chat.id);
    const arg = ctx.match.trim();

    if (arg) {
      let validatedUrl: string;
      try {
        validatedUrl = validatePublicHttpUrl(arg);
      } catch (err) {
        await ctx.reply(
          err instanceof Error ? err.message : 'URL inválida.',
        );
        return;
      }

      try {
        await ctx.replyWithChatAction('typing');
        const summary = await webLoader.listSections(validatedUrl);
        await sessionStore.setSourceUrl(userId, validatedUrl);
        await ctx.reply(
          [
            `Fuente actualizada para tu chat:`,
            `Título: ${summary.title}`,
            `URL: ${summary.url}`,
            `Secciones limpias: ${summary.sections.length} (${summary.totalChars.toLocaleString('es-ES')} caracteres)`,
            '',
            'Se reinició tu historial para evitar mezclar contextos.',
          ].join('\n'),
        );
      } catch (err) {
        console.error('[Bot /source] Error cargando URL:', err);
        await ctx.reply(
          `No pude cargar ni extraer contenido de esa URL: ${err instanceof Error ? err.message : 'error desconocido'}`,
        );
      }
      return;
    }

    try {
      const activeUrl = (await sessionStore.getSourceUrl(userId)) ?? botConfig.targetWebUrl;
      await ctx.replyWithChatAction('typing');
      const summary = await webLoader.listSections(activeUrl);
      const topSections = summary.sections
        .slice(0, 12)
        .map((s) => `• ${s.title}`)
        .join('\n');
      const more =
        summary.sections.length > 12
          ? `\n… y ${summary.sections.length - 12} secciones más.`
          : '';

      await ctx.reply(
        [
          `Fuente activa: ${summary.title}`,
          `URL: ${summary.url}`,
          `Texto limpio: ${summary.totalChars.toLocaleString('es-ES')} caracteres en ${summary.sections.length} secciones.`,
          '',
          'Secciones principales:',
          `${topSections}${more}`,
        ].join('\n'),
      );
    } catch (err) {
      console.error('[Bot /source] Error leyendo fuente:', err);
      await ctx.reply(
        'Ocurrió un error al consultar la fuente web configurada. Intenta nuevamente en unos segundos.',
      );
    }
  });

  bot.on('message:text', async (ctx) => {
    const question = ctx.message.text.trim();
    if (!question || question.startsWith('/')) return;

    const userId = String(ctx.chat.id);
    try {
      const { history, sourceUrl } = await sessionStore.getConversation(userId);
      const activeUrl = sourceUrl ?? botConfig.targetWebUrl;
      await ctx.replyWithChatAction('typing');
      const result = await agent.answer({
        question,
        history,
        sourceUrl: activeUrl,
      });

      await sessionStore.appendTurn(userId, question, result.reply);

      const chunks = splitTelegramMessage(result.reply);
      for (const chunk of chunks) {
        await ctx.reply(chunk);
      }
    } catch (err) {
      console.error(`[Bot] Error respondiendo a chat ${userId}:`, err);
      await ctx.reply(
        'Lo siento, ocurrió un error temporal al consultar el servicio de IA o la página fuente. Por favor intenta de nuevo en unos segundos.',
      );
    }
  });

  bot.catch((err) => {
    console.error('[Bot] Error no controlado en middleware de Telegram:', err.error);
  });

  return bot;
}
