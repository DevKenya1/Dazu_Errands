import { createHash, timingSafeEqual } from "node:crypto";
import type { User } from "../../domain/entities";
import type { AppDeps } from "../deps";
import { AppError } from "../errors";

const OTP_TTL_SECONDS = 5 * 60;
const MAX_OTP_ATTEMPTS = 5;

const hashCode = (phone: string, code: string) => createHash("sha256").update(`${phone}:${code}`).digest("hex");

/** Step 1 of login: text a 6-digit code to the phone. */
export class RequestOtp {
  constructor(private deps: AppDeps) {}

  async execute(input: { phone: string }): Promise<{ expiresInSeconds: number; demoCode?: string }> {
    const { uow, clock, ids, sms, settings } = this.deps;
    const code = ids.newDigits(6);
    const expiresAt = new Date(clock.now().getTime() + OTP_TTL_SECONDS * 1000);
    await uow.run((r) => r.otps.save({ phone: input.phone, codeHash: hashCode(input.phone, code), expiresAt }));
    await sms.send(input.phone, `Your Dazu Errands code is ${code}. It expires in 5 minutes.`);
    return { expiresInSeconds: OTP_TTL_SECONDS, ...(settings.demoMode ? { demoCode: code } : {}) };
  }
}

/** Step 2 of login: check the code, create the account on first sign-in, and issue a JWT. */
export class VerifyOtp {
  constructor(private deps: AppDeps) {}

  async execute(input: {
    phone: string;
    code: string;
    role: "CUSTOMER" | "RUNNER";
    name?: string;
  }): Promise<{ token: string; user: User }> {
    const { uow, clock, ids, tokens } = this.deps;

    const verdict = await uow.run(async (r) => {
      const rec = await r.otps.find(input.phone);
      if (!rec || rec.expiresAt.getTime() < clock.now().getTime()) return "invalid" as const;
      if (rec.attempts >= MAX_OTP_ATTEMPTS) return "locked" as const;
      const a = Buffer.from(rec.codeHash);
      const b = Buffer.from(hashCode(input.phone, input.code));
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        await r.otps.incrementAttempts(input.phone);
        return "invalid" as const;
      }
      return "ok" as const;
    });
    if (verdict === "locked") throw new AppError("RATE_LIMITED", "OTP_LOCKED", "Too many wrong codes; request a new one");
    if (verdict === "invalid") throw new AppError("VALIDATION", "INVALID_CODE", "That code is wrong or has expired");

    // The code is only used up once the account step succeeds, so a missing name does not waste it.
    const user = await uow.run(async (r) => {
      const existing = await r.users.findByPhone(input.phone);
      if (existing) {
        await r.otps.delete(input.phone); // a code works once
        return existing;
      }
      if (!input.name) throw new AppError("VALIDATION", "NAME_REQUIRED", "Tell us your name to create your account");
      const created = await r.users.create({ id: ids.newId(), role: input.role, name: input.name, phone: input.phone });
      if (created.role === "RUNNER") await r.runners.createProfile(created.id); // starts at tier 0, offline
      await r.otps.delete(input.phone);
      return created;
    });
    if (!user.isActive) throw new AppError("FORBIDDEN", "ACCOUNT_DISABLED", "This account is disabled");

    return { token: tokens.sign({ userId: user.id, role: user.role }), user };
  }
}

export class GetMe {
  constructor(private deps: AppDeps) {}
  async execute(input: { userId: string }): Promise<User> {
    const user = await this.deps.uow.run((r) => r.users.findById(input.userId));
    if (!user) throw new AppError("UNAUTHENTICATED", "UNKNOWN_USER", "Account no longer exists");
    return user;
  }
}
