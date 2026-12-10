# RFC-001 — Generación promocional con FLUX

**Estado:** Implementado y probado en vivo

**Fecha:** 2026-12-10

## Contexto y decisión

El reto requiere generar por API tres piezas de una marca ficticia. Se eligió FLUX.2 [klein] 4B en Cloudflare Workers AI porque admite dimensiones explícitas para los tres formatos. La API de imágenes de Gemini devolvió un error de cuota en el proyecto gratuito. El CLI conserva Gemini como alternativa al indicar `--model`.

## Implementación

1. [generate-images.ts](../../src/cli/generate-images.ts) valida los argumentos y selecciona el cliente. `--dry-run` muestra los prompts sin consumir cuota.
2. [prompts.ts](../../src/images/prompts.ts) compone una instrucción por formato con el producto, la composición y la identidad visual de Bruma Café.
3. [flux-client.ts](../../src/ai/flux-client.ts) envía el prompt y las dimensiones a Workers AI. Decodifica la respuesta y comprueba la proporción real.
4. [image-generator.ts](../../src/images/image-generator.ts) guarda cada imagen y escribe un manifiesto por ejecución con metadatos y fallos. Si falla una pieza, continúa con las demás y el CLI retorna código distinto de cero.

## Pasos y verificación

1. Configura `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_API_TOKEN` en `.env`.
2. Ejecuta `npm run generate:images -- --dry-run` para revisar los prompts.
3. Ejecuta `npm run generate:images` y revisa `output/promo/manifest.json`.
4. Abre las tres imágenes. La prueba real produjo [1:1 a 1024 × 1024](../../output/promo-flux-prueba/bruma-cafe-1x1-feed.jpg), [16:9 a 1024 × 576](../../output/promo/bruma-cafe-16x9-banner.jpg) y [9:16 a 576 × 1024](../../output/promo/bruma-cafe-9x16-story.jpg) en ejecuciones separadas. Se observaron rechazos HTTP 400 intermitentes y su causa exacta quedó sin confirmar.

## Posibles mejoras

- Registrar el código de error del proveedor sin incluir credenciales. Reintentar con espera limitada solo ante errores transitorios identificados.
- Permitir reanudar una campaña y combinar los resultados por formato para que un reintento conserve el historial del manifiesto.
- Añadir pruebas para imágenes de proporción incorrecta, respuestas sin imagen y fallos parciales de una campaña.
