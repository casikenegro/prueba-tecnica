import { webhookCallback } from 'grammy';
import { GeminiClient } from '../src/ai/gemini-client.js';
import { SupportAgent } from '../src/ai/support-agent.js';
import { RedisSessionStore } from '../src/bot/redis-session-store.js';
import { createTelegramBot } from '../src/bot/telegram-bot.js';
import { getBotConfig, getGeminiConfig } from '../src/config/env.js';
import { WebContextLoader } from '../src/web/context-loader.js';

let cachedHandler: ((request: Request) => Promise<Response>) | null = null;

function getWebhookHandler(): (request: Request) => Promise<Response> {
  if (cachedHandler) return cachedHandler;

  const geminiConfig = getGeminiConfig();
  const botConfig = getBotConfig();

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim() || process.env.KV_REST_API_URL?.trim();
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim() || process.env.KV_REST_API_TOKEN?.trim();
  if (!redisUrl || !redisToken) throw new Error('Configura las credenciales REST de Redis.');

  const gemini = new GeminiClient({ ...geminiConfig, timeoutMs: Math.min(geminiConfig.timeoutMs, 12_000) });
  const webLoader = new WebContextLoader({
    defaultUrl: botConfig.targetWebUrl,
    cacheTtlMs: botConfig.webCacheTtlMs,
    timeoutMs: 8_000,
  });
  const agent = new SupportAgent(gemini, webLoader, 38_000);
  const sessionStore = new RedisSessionStore(
    redisUrl, redisToken, botConfig.telegramBotToken.split(':')[0]!, botConfig.historyTtlMs, botConfig.historyMaxTurns,
  );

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
        error: 'Internal server error',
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
