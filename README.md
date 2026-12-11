# Reto Técnico — Imágenes con FLUX y bot de Telegram con Gemini

Solución en **TypeScript / Node.js** con cliente REST nativo para la **Gemini Developer API** (Google AI Studio), limpieza de contexto web, historial por usuario, **tool calling estructurado**, **servidor MCP** y soporte de despliegue tanto en **VPS (polling)** como en **Vercel (webhook serverless)**.

---

## Arquitectura del proyecto

```text
├── src/
│   ├── ai/
│   │   ├── flux-client.ts          # Generación de imágenes con FLUX en Cloudflare Workers AI
│   │   ├── gemini-client.ts        # Cliente HTTP para Gemini y tool calling
│   │   └── support-agent.ts        # Agente estrictamente anclado al contexto web con tool calling estructurado
│   ├── images/
│   │   ├── prompts.ts              # Brief y prompts publicitarios por formato (1:1, 16:9, 9:16)
│   │   ├── image-dimensions.ts     # Lector de dimensiones PNG/JPEG/WebP sin dependencias nativas
│   │   └── image-generator.ts      # Generación programática + escritura de archivos y manifest.json
│   ├── web/
│   │   └── context-loader.ts       # Descarga, limpieza HTML (Cheerio), segmentación por secciones, caché TTL y búsqueda
│   ├── bot/
│   │   ├── session-store.ts        # Historial conversacional aislado por usuario (ventana deslizante + TTL)
│   │   └── telegram-bot.ts         # Bot de Telegram (grammY) con comandos /start, /help, /source, /reset
│   ├── mcp/
│   │   └── web-context-server.ts   # (Plus) Servidor MCP por stdio que expone las mismas tools de contexto web
│   ├── config/env.ts               # Validación tipada de variables de entorno
│   └── cli/
│       ├── generate-images.ts      # CLI Parte 1
│       ├── run-bot.ts              # CLI Parte 2 (modo polling local / VPS)
│       ├── test-agent.ts           # CLI para probar el agente de soporte directamente en terminal
│       └── set-webhook.ts          # CLI para configurar/quitar webhook en Telegram
├── api/
│   ├── telegram.ts                 # Vercel Function POST /api/telegram (webhook)
│   └── health.ts                   # Vercel Function GET /api/health
└── tests/                          # Pruebas unitarias con Vitest
```

---

## Requisitos e instalación

Las decisiones técnicas, los pasos de cada flujo y sus mejoras pendientes están documentados en los [RFC del proyecto](docs/rfc/README.md).

- **Node.js >= 20**
- Una API Key de **Google AI Studio (Gemini)**: `GEMINI_API_KEY`
- Un token de bot de Telegram obtenido con `@BotFather`: `TELEGRAM_BOT_TOKEN`
- Para generar imágenes, un ID de cuenta de Cloudflare y un token con permiso Workers AI Read: `CLOUDFLARE_ACCOUNT_ID` y `CLOUDFLARE_API_TOKEN`.

```bash
npm install
cp .env.example .env
# Completa las credenciales de cada parte en .env
```

---

## Parte 1: Generación automatizada de imágenes promocionales

Genera piezas promocionales para la marca ficticia **Bruma Café** (o la marca indicada por CLI) en los formatos **1:1**, **16:9** y **9:16** con **FLUX.2 [klein] 4B** mediante Cloudflare Workers AI. El comando usa el ID de cuenta y el token de Cloudflare de `.env`.

```bash
# Generar los 3 formatos (1:1, 16:9, 9:16) en ./output/promo
npm run generate:images

# Previsualizar prompts sin consumir API
npm run generate:images -- --dry-run

# Personalizar marca o formatos
npm run generate:images -- --brand "PulseFlow" --tagline "Tu día bajo control" --formats 1:1,16:9,9:16

# Solicitar un titular visible y un tema de hasta 100 caracteres cada uno
npm run generate:images -- --formats 1:1 --title "El sabor de diciembre" --theme "Navidad minimalista" --out output/promo-demo
```

**Salida generada (`output/promo/`):**
- `bruma-cafe-1x1-feed.jpg` (1:1 — feed cuadrado)
- `bruma-cafe-16x9-banner.jpg` (16:9 — banner horizontal)
- `bruma-cafe-9x16-story.jpg` (9:16 — historia / reel vertical)
- `manifest.json` (metadatos: modelo usado, dimensiones reales en píxeles, peso, prompt y duración)

---

## Parte 2: Bot de soporte en Telegram con contexto web

El bot descarga y limpia la página pública configurada en `TARGET_WEB_URL` (por defecto `https://es.wikipedia.org/wiki/Inteligencia_artificial`), elimina ruido HTML (scripts, estilos, navegación, referencias, cajas laterales) y organiza el texto en secciones consultables.

### Cómo garantiza respuestas fieles + historial + tool calling (Plus)

1. **Tool calling estructurado (Gemini Function Calling):** el modelo dispone de tres herramientas determinísticas sobre el texto limpio:
   - `list_source_sections` — consulta el índice de secciones de la web cargada.
   - `search_web_context(query, limit)` — busca fragmentos relevantes sin sensibilidad a acentos.
   - `read_section(section_id)` — lee una sección completa cuando necesita más detalle.
2. **Grounding estricto:** si el dato no aparece en la fuente web, el bot indica claramente que la información no está disponible en la fuente configurada.
3. **Historial por usuario:** `InMemorySessionStore` guarda una ventana deslizante por `chatId` (configurable con `HISTORY_MAX_TURNS` y `HISTORY_TTL_MINUTES`), permitiendo preguntas de seguimiento y reinicio con `/reset`.

### Ejecutar en local o VPS (modo polling)

```bash
npm run bot
```

Comandos dentro de Telegram:
- `/start` — Bienvenida y fuente activa
- `/source` — Muestra título, tamaño limpio y secciones cargadas
- `/source <url>` — Cambia la página pública fuente para ese chat (bloquea hosts privados/locales por seguridad)
- `/reset` — Limpia el historial de conversación del usuario
- `/help` — Ayuda rápida

### Probar el agente desde terminal (sin Telegram)

```bash
npm run agent:cli
# o una consulta puntual:
npm run agent:cli -- --question "¿Quién acuñó el término inteligencia artificial?"
```

---

## Plus: Servidor MCP (Model Context Protocol)

El mismo motor de extracción y búsqueda web se expone como servidor MCP por `stdio`:

```bash
npm run mcp
```

Expone las herramientas `list_source_sections`, `search_web_context` y `read_section` compatibles con cualquier cliente MCP.

---

## Despliegue (Vercel o VPS)

### Opción A: Vercel (Serverless Webhook)

1. Importa el repositorio en Vercel con el preset **Other**. Usa como raíz el directorio que contiene `package.json` y `vercel.json`. Configura `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TARGET_WEB_URL`, `TELEGRAM_WEBHOOK_SECRET`, `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN`. Redis conserva las conversaciones del webhook entre instancias. Los valores de Cloudflare solo se usan en el CLI de imágenes.
2. Verifica salud en `GET https://tu-app.vercel.app/api/health`.
3. Detén el bot local antes de registrar el webhook. Usa el mismo `TELEGRAM_WEBHOOK_SECRET` en tu `.env` local y en Vercel:
   ```bash
   npm run webhook:set -- https://tu-app.vercel.app/api/telegram
   ```

> Para volver a modo polling local después de usar webhook, ejecuta `npm run webhook:set -- --delete`.

### Opción B: VPS (Node.js + PM2)

```bash
npm run build
pm2 start dist/src/cli/run-bot.js --name telegram-support-bot
```

---

## Pruebas y verificación

```bash
npm run typecheck   # TypeScript strict (tsc --noEmit)
npm test            # Pruebas unitarias (Vitest)
npm run build       # Compilación a dist/
```
