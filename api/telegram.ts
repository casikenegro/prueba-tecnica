import { webhookCallback } from 'grammy';
import { GeminiClient } from '../src/ai/gemini-client.js';
import { SupportAgent } from '../src/ai/support-agent.js';
import { InMemorySessionStore } from '../src/bot/session-store.js';
import { createTelegramBot } from '../src/bot/telegram-bot.js';
import { getBotConfig, getGeminiConfig } from '../src/config/env.js';
import { WebContextLoader } from '../src/web/context-loader.js';

let cachedHandler: ((request: Request) => Promise<Response>) | null = null;

function getWebhookHandler(): (request: Request) => Promise<Response> {
  if (cachedHandler) return cachedHandler;

  const geminiConfig = getGeminiConfig();
  const botConfig = getBotConfig();

  const gemini = new GeminiClient(geminiConfig);
  const webLoader = new WebContextLoader({
    defaultUrl: botConfig.targetWebUrl,
    cacheTtlMs: botConfig.webCacheTtlMs,
  });
  const agent = new SupportAgent(gemini, webLoader);
  const sessionStore = new InMemorySessionStore({
    maxTurns: botConfig.historyMaxTurns,
    ttlMs: botConfig.historyTtlMs,
  });

  const bot = createTelegramBot({
    botConfig,
    agent,
    webLoader,
    sessionStore,
  });

  cachedHandler = webhookCallback(bot, 'std/http', {
    secretToken: botConfig.webhookSecret,
    timeoutMilliseconds: 55_000,
  });

  return cachedHandler;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const handler = getWebhookHandler();
    return await handler(request);
  } catch (err) {
    console.error('[Vercel /api/telegram] Error:', err);
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Internal server error',
      },
      { status: 500 },
    );
  }
}

export async function GET(): Promise<Response> {
  return Response.json({
    ok: true,
    service: 'telegram-support-webhook',
    message: 'Usa POST desde Telegram Webhook para entregar actualizaciones.',
  });
}
