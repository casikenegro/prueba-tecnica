import path from 'node:path';
import { GeminiClient, type AspectRatio } from '../ai/gemini-client.js';
import { FluxClient } from '../ai/flux-client.js';
import { ConfigError, getGeminiConfig } from '../config/env.js';
import { generatePromoCampaign } from '../images/image-generator.js';
import {
  ALL_ASPECT_RATIOS,
  buildPromoPrompt,
  DEFAULT_BRAND_BRIEF,
  type BrandBrief,
} from '../images/prompts.js';

interface CliArgs {
  brand: string;
  tagline: string;
  description: string;
  title?: string;
  theme?: string;
  formats: AspectRatio[];
  outDir: string;
  model?: string;
  dryRun: boolean;
  help: boolean;
}

function parseFormats(raw: string): AspectRatio[] {
  const allowed = new Set<AspectRatio>(ALL_ASPECT_RATIOS);
  const parsed = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (parsed.length === 0) {
    throw new Error('Debes indicar al menos un formato en --formats (1:1, 16:9, 9:16)');
  }

  for (const item of parsed) {
    if (!allowed.has(item as AspectRatio)) {
      throw new Error(
        `Formato no soportado "${item}". Valores permitidos: 1:1, 16:9, 9:16`,
      );
    }
  }
  return Array.from(new Set(parsed)) as AspectRatio[];
}

function readCreativeText(flag: string, value?: string): string {
  const text = value?.trim();
  if (!text || text.startsWith('--') || Array.from(text).length > 100) {
    throw new Error(`${flag} requiere un texto de 1 a 100 caracteres.`);
  }
  return text;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    brand: DEFAULT_BRAND_BRIEF.name,
    tagline: DEFAULT_BRAND_BRIEF.tagline,
    description: DEFAULT_BRAND_BRIEF.productDescription,
    formats: [...ALL_ASPECT_RATIOS],
    outDir: path.join(process.cwd(), 'output', 'promo'),
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      args.help = true;
    } else if (token === '--dry-run') {
      args.dryRun = true;
    } else if (token === '--title' || token === '--theme') {
      args[token === '--title' ? 'title' : 'theme'] = readCreativeText(token, argv[++i]);
    } else if (token === '--brand' && argv[i + 1]) {
      args.brand = argv[++i]!;
    } else if (token === '--tagline' && argv[i + 1]) {
      args.tagline = argv[++i]!;
    } else if (token === '--description' && argv[i + 1]) {
      args.description = argv[++i]!;
    } else if (token === '--formats' && argv[i + 1]) {
      args.formats = parseFormats(argv[++i]!);
    } else if (token === '--out' && argv[i + 1]) {
      args.outDir = argv[++i]!;
    } else if (token === '--model' && argv[i + 1]) {
      args.model = argv[++i]!;
    } else {
      throw new Error(`Opción desconocida o sin valor: "${token}". Usa --help.`);
    }
  }

  return args;
}

function printHelp(): void {
  console.log(`
Generador de Imágenes Promocionales con FLUX (Parte 1)

Uso:
  npm run generate:images -- [opciones]

Opciones:
  --brand <nombre>          Nombre de la marca o producto (default: "${DEFAULT_BRAND_BRIEF.name}")
  --tagline <frase>         Eslogan de campaña
  --description <texto>     Descripción visual del producto
  --title <texto>           Titular solicitado dentro de la imagen (máximo 100 caracteres)
  --theme <texto>           Tema que guía la escena y la paleta (máximo 100 caracteres)
  --formats <lista>         Formatos separados por coma: 1:1,16:9,9:16 (default: todos)
  --out <carpeta>           Directorio de salida (default: ./output/promo)
  --model <modelo>          Usa Gemini con el modelo indicado en lugar de FLUX
  --dry-run                 Muestra los prompts sin llamar a la API
  -h, --help                Muestra esta ayuda
`);
}

async function main(): Promise<void> {
  const cli = parseArgs(process.argv.slice(2));
  if (cli.help) {
    printHelp();
    return;
  }

  const brief: BrandBrief = {
    ...DEFAULT_BRAND_BRIEF,
    name: cli.brand,
    tagline: cli.tagline,
    productDescription: cli.description,
    title: cli.title,
    theme: cli.theme,
  };

  console.log(`\n=== Generador Promocional ${cli.model ? 'Gemini' : 'FLUX'} ===`);
  console.log(`Marca:    ${brief.name}`);
  console.log(`Formatos: ${cli.formats.join(', ')}`);
  console.log(`Salida:   ${path.resolve(cli.outDir)}\n`);

  if (cli.dryRun) {
    for (const ratio of cli.formats) {
      console.log(`--- [${ratio}] ---`);
      console.log(buildPromoPrompt(ratio, brief));
      console.log('');
    }
    return;
  }

  const client = cli.model
    ? new GeminiClient({ ...getGeminiConfig(), imageModel: cli.model })
    : createFluxClient();

  const manifest = await generatePromoCampaign({
    client,
    outputDir: cli.outDir,
    brief,
    formats: cli.formats,
    onProgress: (ev) => {
      const prefix =
        ev.stage === 'done' ? '[OK]' : ev.stage === 'error' ? '[ERROR]' : '[...]';
      console.log(`${prefix} ${ev.message}`);
    },
  });

  console.log('\n=== Resumen ===');
  console.log(`Generadas: ${manifest.pieces.length}/${cli.formats.length}`);
  for (const piece of manifest.pieces) {
    console.log(`Imagen ${piece.aspectRatio}: ${piece.filePath}`);
  }
  console.log(`Manifest:  ${path.join(manifest.outputDir, 'manifest.json')}`);

  if (manifest.failures.length > 0) {
    console.error(`\nFallaron ${manifest.failures.length} formato(s).`);
    process.exitCode = 1;
  }
}

function createFluxClient(): FluxClient {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (!accountId || !apiToken) {
    throw new Error('Configura CLOUDFLARE_ACCOUNT_ID y CLOUDFLARE_API_TOKEN en .env para usar FLUX.');
  }
  return new FluxClient(accountId, apiToken);
}

main().catch((err) => {
  if (err instanceof ConfigError) {
    console.error(`\n[Config] ${err.message}`);
  } else {
    console.error(`\n[Fatal] ${err instanceof Error ? err.message : String(err)}`);
  }
  process.exitCode = 1;
});
