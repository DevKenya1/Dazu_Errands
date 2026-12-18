import { randomInt, randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import type { Clock, EventBus, IdGenerator, TokenClaims, TokenService } from "../application/ports/providers";

export class SystemClock implements Clock {
  now() {
    return new Date();
  }
}

export class CryptoIdGenerator implements IdGenerator {
  newId() {
    return randomUUID();
  }
  newDigits(length: number) {
    return Array.from({ length }, () => randomInt(0, 10)).join("");
  }
}

export class JwtTokenService implements TokenService {
  constructor(
    private readonly secret: string,
    private readonly expiresInSeconds = 7 * 24 * 3600,
  ) {}

  sign(claims: TokenClaims) {
    return jwt.sign({ role: claims.role }, this.secret, { subject: claims.userId, expiresIn: this.expiresInSeconds });
  }

  verify(token: string): TokenClaims | null {
    try {
      const p = jwt.verify(token, this.secret);
      if (typeof p === "string" || !p.sub || !["CUSTOMER", "RUNNER", "ADMIN"].includes(p.role)) return null;
      return { userId: p.sub, role: p.role };
    } catch {
      return null;
    }
  }
}

/** Single-process event bus. For several API instances, swap in Redis pub/sub behind the same interface. */
export class InMemoryEventBus implements EventBus {
  private handlers = new Map<string, Set<(e: unknown) => void>>();

  publish(topic: string, event: unknown) {
    for (const h of this.handlers.get(topic) ?? []) {
      try {
        h(event);
      } catch (e) {
        console.error("Event handler failed", e);
      }
    }
  }

  subscribe(topic: string, handler: (e: unknown) => void) {
    const set = this.handlers.get(topic) ?? new Set();
    set.add(handler);
    this.handlers.set(topic, set);
    return () => {
      set.delete(handler);
      if (set.size === 0) this.handlers.delete(topic);
    };
  }
}
