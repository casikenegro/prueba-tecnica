import type { AspectRatio } from '../ai/gemini-client.js';

export interface BrandBrief {
  name: string;
  tagline: string;
  productDescription: string;
  visualStyle: string;
  title?: string;
  theme?: string;
}

export interface PromoPieceSpec {
  aspectRatio: AspectRatio;
  slug: string;
  channel: string;
  compositionGuidance: string;
}

export const DEFAULT_BRAND_BRIEF: BrandBrief = {
  name: 'Bruma Café',
  tagline: 'Tostado de altura, energía sin prisa',
  productDescription:
    'café de especialidad artesanal en empaque negro mate con acentos terracota y botella de vidrio ámbar de cold brew',
  visualStyle:
    'fotografía publicitaria editorial de estudio, iluminación cálida natural dorada, textura de piedra travertino y madera oscura, estética minimalista premium, ultra nítida, sin texto distorsionado ni marcas de agua',
};

export const PROMO_SPECS: Record<AspectRatio, PromoPieceSpec> = {
  '1:1': {
    aspectRatio: '1:1',
    slug: '1x1-feed',
    channel: 'Post cuadrado (Instagram / LinkedIn Feed)',
    compositionGuidance:
      'Composición cuadrada equilibrada y centrada. Primer plano editorial del producto sobre una losa de travertino cálido con una taza de espresso recién servido, granos tostados dispersos y rayos suaves de luz matutina.',
  },
  '16:9': {
    aspectRatio: '16:9',
    slug: '16x9-banner',
    channel: 'Banner horizontal (Web Hero / YouTube / LinkedIn Cover)',
    compositionGuidance:
      'Composición panorámica cinematográfica en 16:9. El producto ubicado en el tercio derecho sobre una barra minimalista de madera oscura con vertido dinámico de cold brew sobre hielo cristalino; deja espacio negativo limpio y cálido en el tercio izquierdo ideal para titulares de campaña.',
  },
  '9:16': {
    aspectRatio: '9:16',
    slug: '9x16-story',
    channel: 'Formato vertical (Instagram Stories / Reels / TikTok)',
    compositionGuidance:
      'Composición vertical de alto impacto en 9:16. Toma dramática en ángulo ligeramente contrapicado del producto con gotas frescas de condensación, granos de café suspendidos en el aire e iluminación de contorno dorada; mantén aire limpio arriba y abajo para botones de llamada a la acción.',
  },
};

export const ALL_ASPECT_RATIOS: AspectRatio[] = ['1:1', '16:9', '9:16'];

export function buildPromoPrompt(
  aspectRatio: AspectRatio,
  brief: BrandBrief = DEFAULT_BRAND_BRIEF,
): string {
  const spec = PROMO_SPECS[aspectRatio];
  return [
    `Crea una pieza promocional publicitaria de alta gama para la marca "${brief.name}" (${brief.tagline}).`,
    `Producto principal: ${brief.productDescription}.`,
    `Formato y canal: ${aspectRatio} — ${spec.channel}.`,
    `Dirección de composición: ${spec.compositionGuidance}`,
    `Estilo visual: ${brief.visualStyle}.`,
    ...(brief.theme ? [`Tema principal: ${brief.theme}. Adapta la escena, la paleta y la iluminación a este tema y conserva la proporción y el producto principal.`] : []),
    ...(brief.title ? [`Incluye como titular visible, legible y con la ortografía exacta: ${JSON.stringify(brief.title)}.`] : []),
    'No incluyas párrafos de texto ni precios; si aparece branding en el empaque, que sea minimalista y limpio.',
  ].join('\n');
}
