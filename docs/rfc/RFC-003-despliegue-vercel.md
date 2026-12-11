# RFC-003 — Despliegue del webhook en Vercel

**Estado:** Configuración implementada, despliegue pendiente

**Fecha:** 2026-12-10

## Contexto y decisión

La demo local funciona por polling. El despliegue en Vercel usa un webhook para que Telegram entregue actualizaciones a una función HTTP sin depender de una terminal abierta.

## Implementación

1. [api/health.ts](../../api/health.ts) sirve como comprobación de disponibilidad.
2. [api/telegram.ts](../../api/telegram.ts) recibe las actualizaciones mediante grammY y puede validar el secreto del webhook.
3. [vercel.json](../../vercel.json) configura las funciones y sus tiempos máximos de ejecución.
4. [set-webhook.ts](../../src/cli/set-webhook.ts) registra o elimina el webhook desde la terminal.
5. El preset `Other` publica [public/](../../public/index.html) como salida estática. Las rutas de servidor se despliegan desde `api/`.

## Pasos y criterios de aceptación

1. Importa el repositorio en Vercel. Usa la carpeta que contiene `package.json` y `vercel.json` como raíz.
2. Crea una base Redis en Upstash y copia sus credenciales REST a `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` en Vercel. Configura también `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TARGET_WEB_URL` y `TELEGRAM_WEBHOOK_SECRET`. Guarda el mismo secreto en el `.env` local para registrar el webhook.
3. Despliega, comprueba `GET /api/health` y detén el proceso local de polling.
4. Ejecuta `npm run webhook:set -- https://tu-app.vercel.app/api/telegram` y repite en Telegram las preguntas del [RFC-002](RFC-002-bot-telegram.md).
5. Para volver a polling, elimina el webhook con `npm run webhook:set -- --delete` y arranca `npm run bot`.

## Correcciones aplicadas

- La integración de Upstash desde Vercel Marketplace proporciona `KV_REST_API_URL` y `KV_REST_API_TOKEN`. El webhook acepta esos nombres o las variables `UPSTASH_REDIS_REST_*` de la configuración manual.

- [RedisSessionStore](../../src/bot/redis-session-store.ts) conserva cada sesión bajo una clave que incluye el ID del bot y el chat. Las escrituras atómicas limitan el historial y renuevan el TTL. Usa un bot o base separados para las pruebas si quieres aislar sus conversaciones.
- El webhook espera hasta 55 segundos. El agente tiene un presupuesto de 38 segundos que cancela llamadas a Gemini, con un máximo de 12 segundos por solicitud a Gemini, 8 segundos por descarga web y 3 segundos por llamada a Redis.
- Las pruebas locales verifican el contrato de la llamada REST con respuestas simuladas. Queda pendiente repetir el flujo en Vercel con Redis real y comprobar que el historial sobreviva a un redespliegue.

## Posibles mejoras

- Deduplicar actualizaciones por `update_id` y añadir registros que permitan rastrear una respuesta sin almacenar mensajes ni tokens.
- Incorporar una prueba automatizada del webhook y verificar la recuperación tras un reinicio o un nuevo despliegue.
