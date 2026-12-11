import type { ChatTurn } from '../ai/support-agent.js';
import type { SessionStore } from './session-store.js';

// Redis ejecuta la lectura, modificación y renovación del TTL como una unidad.
const UPDATE = `
local raw = redis.call('GET', KEYS[1])
local session = raw and cjson.decode(raw) or {}
local action = ARGV[1]
if action == 'source' then
  session = {sourceUrl = ARGV[4]}
elseif action == 'clear' then
  if not session.sourceUrl then return redis.call('DEL', KEYS[1]) end
  session.history = nil
else
  local history = session.history or {}
  table.insert(history, {role = 'user', text = ARGV[4]})
  table.insert(history, {role = 'model', text = ARGV[5]})
  while #history > tonumber(ARGV[3]) do table.remove(history, 1) end
  session.history = history
end
return redis.call('PSETEX', KEYS[1], ARGV[2], cjson.encode(session))
`;

export class RedisSessionStore implements SessionStore {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly namespace: string,
    private readonly ttlMs: number,
    private readonly maxTurns: number,
    private readonly request: typeof fetch = fetch,
  ) {
    if (new URL(url).protocol !== 'https:') throw new Error('Redis REST requiere HTTPS.');
  }

  private key(userId: string): string {
    return `prueba-tecnica:${this.namespace}:session:${userId}`;
  }

  private async command<T>(...args: string[]): Promise<T> {
    const response = await this.request(this.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) throw new Error(`Redis REST devolvió HTTP ${response.status}.`);
    const payload = await response.json() as { result?: T; error?: string };
    if (payload.error || payload.result === undefined) throw new Error('Redis REST no pudo ejecutar el comando.');
    return payload.result;
  }

  private async read(userId: string): Promise<{ history?: ChatTurn[]; sourceUrl?: string }> {
    const raw = await this.command<string | null>('GET', this.key(userId));
    return raw ? JSON.parse(raw) : {};
  }

  async getHistory(userId: string): Promise<ChatTurn[]> {
    return (await this.getConversation(userId)).history;
  }

  async getConversation(userId: string): Promise<{ history: ChatTurn[]; sourceUrl?: string }> {
    const { history = [], sourceUrl } = await this.read(userId);
    return { history, sourceUrl };
  }

  async getSourceUrl(userId: string): Promise<string | undefined> {
    return (await this.read(userId)).sourceUrl;
  }

  private async update(userId: string, action: string, ...values: string[]): Promise<void> {
    await this.command('EVAL', UPDATE, '1', this.key(userId), action, String(this.ttlMs), String(this.maxTurns * 2), ...values);
  }

  appendTurn(userId: string, userText: string, modelText: string): Promise<void> {
    return this.update(userId, 'append', userText, modelText);
  }

  setSourceUrl(userId: string, url: string): Promise<void> {
    return this.update(userId, 'source', url);
  }

  clear(userId: string): Promise<void> {
    return this.update(userId, 'clear');
  }
}
