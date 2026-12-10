import { GeminiClient } from '../ai/gemini-client.js';
import { SupportAgent } from '../ai/support-agent.js';
import { InMemorySessionStore } from '../bot/session-store.js';
import { createTelegramBot } from '../bot/telegram-bot.js';
import { ConfigError, getBotConfig, getGeminiConfig } from '../config/env.js';
import { WebContextLoader } from '../web/context-loader.js';

async function main(): Promise<void> {
  const geminiConfig = getGeminiConfig();
  const botConfig = getBotConfig();

  const gemini = new GeminiClient(geminiConfig);
  const webLoader = new WebContextLoader({
    defaultUrl: botConfig.targetWebUrl,
    cacheTtlMs: botConfig.webCacheTtlMs,
  });

  console.log('\n=== Bot de Soporte Telegram (Modo Polling CLI / VPS) ===');
  console.log(`Modelo chat: ${geminiConfig.chatModel}`);
  console.log(`Fuente web:  ${botConfig.targetWebUrl}`);

  try {
    const doc = await webLoader.load();
    console.log(
      `Contexto listo: "${doc.title}" — ${doc.sections.length} secciones (${doc.totalChars.toLocaleString('es-ES')} chars limpios)`,
    );
  } catch (err) {
    console.warn(
      `[Aviso] No se pudo precargar la web al inicio (${err instanceof Error ? err.message : String(err)}). Se reintentará al primer mensaje.`,
    );
  }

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

  const shutdown = async (signal: string) => {
    console.log(`\nRecibido ${signal}, deteniendo bot...`);
    await bot.stop();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  await bot.api.deleteWebhook({ drop_pending_updates: false });
  console.log('Bot escuchando mensajes en Telegram (Ctrl+C para detener)...\n');

  await bot.start({
    onStart: (botInfo) => {
      console.log(`Conectado como @${botInfo.username} (id: ${botInfo.id})`);
    },
  });
}

main().catch((err) => {
  if (err instanceof ConfigError) {
    console.error(`\n[Config] ${err.message}`);
  } else {
    console.error(`\n[Fatal] ${err instanceof Error ? err.message : String(err)}`);
  }
  process.exitCode = 1;
});
