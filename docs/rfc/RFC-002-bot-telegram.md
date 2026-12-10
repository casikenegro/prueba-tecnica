# RFC-002 — Bot de Telegram con contexto web

**Estado:** Implementado y probado en vivo en polling

**Fecha:** 2026-12-10

## Contexto y decisión

El bot debe responder preguntas de seguimiento y limitar sus afirmaciones a una web pública. Se eligió Gemini con tool calling para consultar secciones del texto limpio sin enviar toda la página en cada turno. Para la demo local, el historial se mantiene en memoria con separación por sesión.

## Implementación

1. [context-loader.ts](../../src/web/context-loader.ts) obtiene la página, limpia el HTML, indexa sus secciones y reutiliza el resultado durante el TTL configurado.
2. [telegram-bot.ts](../../src/bot/telegram-bot.ts) recibe los mensajes, gestiona los comandos y conecta la interacción con la sesión correspondiente.
3. [session-store.ts](../../src/bot/session-store.ts) conserva un historial acotado por sesión y aplica expiración.
4. [support-agent.ts](../../src/ai/support-agent.ts) pasa el historial a Gemini, ejecuta las herramientas de contexto solicitadas e instruye al modelo para que indique cuando la fuente carece del dato.
5. [web-context-server.ts](../../src/mcp/web-context-server.ts) expone el contexto también por MCP para clientes compatibles. El bot usa tool calling directamente.

## Pasos y verificación

1. Configura `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN` y `TARGET_WEB_URL` siguiendo `.env.example`.
2. Ejecuta `npm run bot`. El CLI carga la fuente y conecta con Telegram por polling.
3. Abre el bot y envía `/start`. Pregunta «¿Quién acuñó el término inteligencia artificial según la página?», después «¿Y en qué año?» y finalmente «¿Cuánto cuesta un café espresso hoy en Caracas?».
4. En la prueba en vivo, el bot citó la sección Denominación, retomó el hilo con 1956 e indicó que el precio del café no estaba en la fuente. El aislamiento entre sesiones tiene cobertura unitaria y queda pendiente una comprobación en vivo con dos cuentas.

## Posibles mejoras

- Guardar el historial en un almacén con TTL si el bot necesita sobrevivir a reinicios o ejecutarse en varias instancias.
- Añadir un conjunto de preguntas de evaluación con respuestas esperadas, citas verificables y casos de ausencia de evidencia.
- Añadir límites por usuario y controlar las fuentes configurables antes de habilitar el bot a un público amplio.
