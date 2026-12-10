import { Bot } from 'grammy';
import { ConfigError, getBotConfig } from '../config/env.js';

async function main(): Promise<void> {
  const arg = process.argv[2]?.trim();
  const config = getBotConfig();
  const bot = new Bot(config.telegramBotToken);

  if (!arg || arg === '--help' || arg === '-h') {
    console.log(`
Configuración de Webhook de Telegram (para Vercel o VPS con HTTPS)

Uso:
  npm run webhook:set -- https://tu-proyecto.vercel.app/api/telegram
  npm run webhook:set -- --delete
  npm run webhook:set -- --info
`);
    return;
  }

  if (arg === '--info') {
    const info = await bot.api.getWebhookInfo();
    console.log(JSON.stringify(info, null, 2));
    return;
  }

  if (arg === '--delete') {
    await bot.api.deleteWebhook({ drop_pending_updates: false });
    console.log('Webhook eliminado. Puedes usar modo polling (`npm run bot`).');
    return;
  }

  const parsed = new URL(arg);
  if (parsed.protocol !== 'https:') {
    throw new Error('Telegram exige HTTPS para webhooks.');
  }

  await bot.api.setWebhook(parsed.toString(), {
    ...(config.webhookSecret ? { secret_token: config.webhookSecret } : {}),
  });

  console.log(`Webhook configurado en: ${parsed.toString()}`);
  if (config.webhookSecret) {
    console.log('Secret token de verificación activado (TELEGRAM_WEBHOOK_SECRET).');
  }
}

main().catch((err) => {
  if (err instanceof ConfigError) {
    console.error(`\n[Config] ${err.message}`);
  } else {
    console.error(`\n[Fatal] ${err instanceof Error ? err.message : String(err)}`);
  }
  process.exitCode = 1;
});
