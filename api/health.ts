import { DEFAULT_CHAT_MODEL, DEFAULT_IMAGE_MODEL, getTargetWebUrl } from '../src/config/env.js';

export async function GET(): Promise<Response> {
  let targetWebUrl = '';
  try {
    targetWebUrl = getTargetWebUrl();
  } catch {
    targetWebUrl = 'invalid';
  }

  return Response.json({
    ok: true,
    runtime: 'nodejs',
    nodeVersion: process.version,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    telegramConfigured: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
    chatModel: process.env.GEMINI_CHAT_MODEL?.trim() || DEFAULT_CHAT_MODEL,
    imageModel: process.env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL,
    targetWebUrl,
    timestamp: new Date().toISOString(),
  });
}
