import type { ChatTurn } from '../ai/support-agent.js';

export interface UserSession {
  userId: string;
  history: ChatTurn[];
  sourceUrl?: string;
  updatedAt: number;
}

export interface SessionStore {
  getHistory(userId: string): ChatTurn[];
  appendTurn(userId: string, userText: string, modelText: string): void;
  getSourceUrl(userId: string): string | undefined;
  setSourceUrl(userId: string, url: string): void;
  clear(userId: string): void;
}

export interface InMemorySessionStoreOptions {
  maxTurns?: number;
  ttlMs?: number;
  nowImpl?: () => number;
}

/**
 * Almacén de historial conversacional por usuario con ventana deslizante y TTL.
 * Mantiene el contexto aislado por chatId de Telegram.
 */
export class InMemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, UserSession>();
  private readonly maxMessages: number;
  private readonly ttlMs: number;
  private readonly nowImpl: () => number;

  constructor(options: InMemorySessionStoreOptions = {}) {
    const maxTurns = Math.max(1, options.maxTurns ?? 12);
    this.maxMessages = maxTurns * 2;
    this.ttlMs = options.ttlMs ?? 60 * 60_000;
    this.nowImpl = options.nowImpl ?? (() => Date.now());
  }

  private getActiveSession(userId: string): UserSession | undefined {
    const existing = this.sessions.get(userId);
    if (!existing) return undefined;
    if (this.nowImpl() - existing.updatedAt > this.ttlMs) {
      this.sessions.delete(userId);
      return undefined;
    }
    return existing;
  }

  getHistory(userId: string): ChatTurn[] {
    const session = this.getActiveSession(userId);
    return session ? [...session.history] : [];
  }

  appendTurn(userId: string, userText: string, modelText: string): void {
    const now = this.nowImpl();
    const session = this.getActiveSession(userId) ?? {
      userId,
      history: [],
      updatedAt: now,
    };

    session.history.push(
      { role: 'user', text: userText },
      { role: 'model', text: modelText },
    );

    if (session.history.length > this.maxMessages) {
      session.history = session.history.slice(-this.maxMessages);
    }

    session.updatedAt = now;
    this.sessions.set(userId, session);
  }

  getSourceUrl(userId: string): string | undefined {
    return this.getActiveSession(userId)?.sourceUrl;
  }

  setSourceUrl(userId: string, url: string): void {
    const now = this.nowImpl();
    const session: UserSession = {
      userId,
      history: [],
      sourceUrl: url,
      updatedAt: now,
    };
    this.sessions.set(userId, session);
  }

  clear(userId: string): void {
    const existing = this.getActiveSession(userId);
    if (!existing) return;
    if (existing.sourceUrl) {
      this.sessions.set(userId, {
        userId,
        history: [],
        sourceUrl: existing.sourceUrl,
        updatedAt: this.nowImpl(),
      });
    } else {
      this.sessions.delete(userId);
    }
  }
}
