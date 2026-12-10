import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { GeminiClient } from '../ai/gemini-client.js';
import { SupportAgent } from '../ai/support-agent.js';
import { InMemorySessionStore } from '../bot/session-store.js';
import { ConfigError, getGeminiConfig, getTargetWebUrl } from '../config/env.js';
import { WebContextLoader } from '../web/context-loader.js';

/**
 * CLI interactivo para probar el agente de soporte web (con historial y tool calling)
 * directamente desde la terminal sin requerir Telegram.
 *
 * Uso:
 *   npm run agent:cli
 *   npm run agent:cli -- --question "¿Qué es la inteligencia artificial?"
 */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  let singleQuestion: string | undefined;
  let customUrl: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    if ((argv[i] === '--question' || argv[i] === '-q') && argv[i + 1]) {
      singleQuestion = argv[++i];
    } else if (argv[i] === '--url' && argv[i + 1]) {
      customUrl = argv[++i];
    }
  }

  const geminiConfig = getGeminiConfig();
  const sourceUrl = customUrl ?? getTargetWebUrl();
  const gemini = new GeminiClient(geminiConfig);
  const webLoader = new WebContextLoader({ defaultUrl: sourceUrl });
  const agent = new SupportAgent(gemini, webLoader);
  const store = new InMemorySessionStore();

  const doc = await webLoader.load(sourceUrl);
  console.log(`\nFuente cargada: "${doc.title}" (${doc.sections.length} secciones, ${doc.totalChars} chars)`);

  const askOnce = async (q: string) => {
    const history = store.getHistory('cli-user');
    const result = await agent.answer({
      question: q,
      history,
      sourceUrl,
    });
    store.appendTurn('cli-user', q, result.reply);
    console.log(`\nBot (${result.model} | tools: ${result.toolsUsed.join(', ') || 'ninguna'}):\n${result.reply}\n`);
  };

  if (singleQuestion) {
    await askOnce(singleQuestion);
    return;
  }

  console.log('Escribe tu pregunta ("reset" para limpiar historial, "salir" para terminar):\n');
  const rl = readline.createInterface({ input, output });
  try {
    while (true) {
      const line = (await rl.question('Tú> ')).trim();
      if (!line) continue;
      if (line.toLowerCase() === 'salir' || line.toLowerCase() === 'exit') break;
      if (line.toLowerCase() === 'reset') {
        store.clear('cli-user');
        console.log('Historial reiniciado.\n');
        continue;
      }
      await askOnce(line);
    }
  } finally {
    rl.close();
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
