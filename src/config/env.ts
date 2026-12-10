import 'dotenv/config';

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export interface GeminiConfig {
  apiKey: string;
  baseUrl: string;
  chatModel: string;
  imageModel: string;
  timeoutMs: number;
}

export interface BotConfig {
  telegramBotToken: string;
  targetWebUrl: string;
  historyMaxTurns: number;
  historyTtlMs: number;
  webCacheTtlMs: number;
  webhookSecret?: string;
}

export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';
export const DEFAULT_CHAT_MODEL = 'gemini-2.5-flash';
export const DEFAULT_IMAGE_MODEL = 'gemini-2.5-flash-image';
export const DEFAULT_TARGET_WEB_URL =
  'https://es.wikipedia.org/wiki/Inteligencia_artificial';

function parsePositiveInt(
  raw: string | undefined,
  fallback: number,
  name: string,
): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new ConfigError(`${name} debe ser un entero positivo (recibido: "${raw}")`);
  }
  return parsed;
}

export function getGeminiConfig(
  env: NodeJS.ProcessEnv = process.env,
): GeminiConfig {
  const apiKey = env.GEMINI_API_KEY?.trim() ?? '';
  if (!apiKey) {
    throw new ConfigError(
      'Falta GEMINI_API_KEY en el entorno (.env). Obtén una en https://aistudio.google.com/apikey',
    );
  }

  return {
    apiKey,
    baseUrl: (env.GEMINI_API_BASE_URL?.trim() || DEFAULT_GEMINI_BASE_URL).replace(
      /\/+$/,
      '',
    ),
    chatModel: env.GEMINI_CHAT_MODEL?.trim() || DEFAULT_CHAT_MODEL,
    imageModel: env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL,
    timeoutMs: parsePositiveInt(env.GEMINI_TIMEOUT_MS, 60_000, 'GEMINI_TIMEOUT_MS'),
  };
}

export function getTargetWebUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.TARGET_WEB_URL?.trim() || DEFAULT_TARGET_WEB_URL;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ConfigError(`TARGET_WEB_URL no es una URL válida: "${raw}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ConfigError(
      `TARGET_WEB_URL debe usar http:// o https:// (recibido: "${parsed.protocol}")`,
    );
  }
  return parsed.toString();
}

export function getBotConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  const telegramBotToken = env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  if (!telegramBotToken) {
    throw new ConfigError(
      'Falta TELEGRAM_BOT_TOKEN en el entorno (.env). Créalo con @BotFather en Telegram.',
    );
  }

  const historyMaxTurns = parsePositiveInt(
    env.HISTORY_MAX_TURNS,
    12,
    'HISTORY_MAX_TURNS',
  );
  const historyTtlMinutes = parsePositiveInt(
    env.HISTORY_TTL_MINUTES,
    60,
    'HISTORY_TTL_MINUTES',
  );
  const webCacheTtlMinutes = parsePositiveInt(
    env.WEB_CACHE_TTL_MINUTES,
    30,
    'WEB_CACHE_TTL_MINUTES',
  );

  const webhookSecret = env.TELEGRAM_WEBHOOK_SECRET?.trim() || undefined;

  return {
    telegramBotToken,
    targetWebUrl: getTargetWebUrl(env),
    historyMaxTurns,
    historyTtlMs: historyTtlMinutes * 60_000,
    webCacheTtlMs: webCacheTtlMinutes * 60_000,
    webhookSecret,
  };
}
