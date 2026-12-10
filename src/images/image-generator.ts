import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  AspectRatio,
  GeminiClient,
  GeneratedImageResult,
} from '../ai/gemini-client.js';
import {
  extensionFromMimeType,
  readImageDimensions,
  type ImageDimensions,
} from './image-dimensions.js';
import {
  ALL_ASPECT_RATIOS,
  buildPromoPrompt,
  DEFAULT_BRAND_BRIEF,
  PROMO_SPECS,
  type BrandBrief,
} from './prompts.js';

export interface GeneratedPieceManifest {
  aspectRatio: AspectRatio;
  channel: string;
  fileName: string;
  filePath: string;
  mimeType: string;
  bytes: number;
  dimensions: ImageDimensions | null;
  model: string;
  durationMs: number;
  prompt: string;
  caption?: string;
}

export interface FailedPieceManifest {
  aspectRatio: AspectRatio;
  channel: string;
  error: string;
}

export interface CampaignManifest {
  generatedAt: string;
  brand: BrandBrief;
  outputDir: string;
  pieces: GeneratedPieceManifest[];
  failures: FailedPieceManifest[];
}

export interface GenerateCampaignOptions {
  client: Pick<GeminiClient, 'generateImage'>;
  outputDir: string;
  brief?: BrandBrief;
  formats?: AspectRatio[];
  onProgress?: (event: {
    stage: 'start' | 'done' | 'error';
    aspectRatio: AspectRatio;
    message: string;
  }) => void;
}

function slugifyBrand(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'promo'
  );
}

export async function generatePromoCampaign(
  options: GenerateCampaignOptions,
): Promise<CampaignManifest> {
  const brief = options.brief ?? DEFAULT_BRAND_BRIEF;
  const formats = options.formats?.length ? options.formats : ALL_ASPECT_RATIOS;
  const resolvedOutDir = path.resolve(options.outputDir);

  await mkdir(resolvedOutDir, { recursive: true });

  const brandSlug = slugifyBrand(brief.name);
  const pieces: GeneratedPieceManifest[] = [];
  const failures: FailedPieceManifest[] = [];

  for (const aspectRatio of formats) {
    const spec = PROMO_SPECS[aspectRatio];
    const prompt = buildPromoPrompt(aspectRatio, brief);

    options.onProgress?.({
      stage: 'start',
      aspectRatio,
      message: `Generando formato ${aspectRatio} (${spec.channel})...`,
    });

    try {
      const generated: GeneratedImageResult = await options.client.generateImage({
        prompt,
        aspectRatio,
      });

      const ext = extensionFromMimeType(generated.mimeType);
      const fileName = `${brandSlug}-${spec.slug}.${ext}`;
      const filePath = path.join(resolvedOutDir, fileName);

      await writeFile(filePath, generated.buffer);

      const dimensions = readImageDimensions(generated.buffer);
      const entry: GeneratedPieceManifest = {
        aspectRatio,
        channel: spec.channel,
        fileName,
        filePath,
        mimeType: generated.mimeType,
        bytes: generated.buffer.length,
        dimensions,
        model: generated.model,
        durationMs: generated.durationMs,
        prompt,
        ...(generated.caption ? { caption: generated.caption } : {}),
      };
      pieces.push(entry);

      const dimLabel = dimensions
        ? `${dimensions.width}x${dimensions.height}`
        : 'dimensiones n/d';
      options.onProgress?.({
        stage: 'done',
        aspectRatio,
        message: `Listo: ${fileName} (${dimLabel}, ${(generated.buffer.length / 1024).toFixed(1)} KB, modelo ${generated.model}, ${(generated.durationMs / 1000).toFixed(1)}s)`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push({
        aspectRatio,
        channel: spec.channel,
        error: message,
      });
      options.onProgress?.({
        stage: 'error',
        aspectRatio,
        message: `Error en ${aspectRatio}: ${message}`,
      });
    }
  }

  const manifest: CampaignManifest = {
    generatedAt: new Date().toISOString(),
    brand: brief,
    outputDir: resolvedOutDir,
    pieces,
    failures,
  };

  await writeFile(
    path.join(resolvedOutDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8',
  );

  return manifest;
}
