import type { TransitionErrorCode } from "../domain/jobStateMachine";

export type AppErrorKind =
  | "VALIDATION"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT" // the request is fine but the current state doesn't allow it
  | "PAYMENT_FAILED"
  | "RATE_LIMITED";

/** Error raised by use cases. The HTTP layer maps `kind` to a status code. */
export class AppError extends Error {
  constructor(
    public readonly kind: AppErrorKind,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError("NOT_FOUND", "NOT_FOUND", `${what} not found`);
export const forbidden = (message = "You cannot do this") => new AppError("FORBIDDEN", "FORBIDDEN", message);

const TRANSITION_KIND: Record<TransitionErrorCode, AppErrorKind> = {
  ILLEGAL_TRANSITION: "CONFLICT",
  ACTOR_NOT_ALLOWED: "FORBIDDEN",
  NOT_YOUR_JOB: "FORBIDDEN",
  OFFER_EXPIRED: "CONFLICT",
  RUNNER_NOT_ELIGIBLE: "CONFLICT",
  WRONG_PIN: "VALIDATION",
  PIN_LOCKED: "CONFLICT",
};

export function fromTransitionError(code: TransitionErrorCode, message: string): AppError {
  return new AppError(TRANSITION_KIND[code], code, message);
}
