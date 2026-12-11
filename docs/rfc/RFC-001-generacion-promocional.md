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

## Correcciones aplicadas

- El CLI acepta `--title` para solicitar un titular visible y `--theme` para orientar la escena. Cada valor admite hasta 100 caracteres y queda registrado en el manifiesto. La terminal muestra la ruta completa de cada imagen. La ortografía del titular depende del modelo.

- El cliente hace hasta tres intentos dentro del mismo límite de 90 segundos ante HTTP 408, 429, 500, 502, 503 y 504. Usa una espera breve y respeta un `Retry-After` numérico de hasta 5 segundos. Si el proveedor pide más tiempo, devuelve el error.
- Los fallos incluyen los códigos numéricos de Cloudflare y el identificador CF-Ray cuando están disponibles. Los HTTP 400 se reportan sin reintento automático. La causa del fallo intermitente observado sigue sin confirmarse.

## Posibles mejoras

- Permitir reanudar una campaña y combinar los resultados por formato para que un reintento conserve el historial del manifiesto.
- Añadir pruebas para imágenes de proporción incorrecta, respuestas sin imagen y fallos parciales de una campaña.
