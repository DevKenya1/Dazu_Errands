import { z } from "zod";

const ConfigSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default("0.0.0.0"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters"),
  /** Browser origin(s) allowed to call the API (comma separated), e.g. https://dazu.example.com */
  FRONTEND_URL: z.string().default("http://localhost:3000"),
  /** DEMO_MODE=true: OTP codes come back in the API response and demo tools are enabled. For testers only. */
  DEMO_MODE: z.stringbool().default(false),
  /**
   * SEED_ON_EMPTY=true: on startup, create the demo accounts if (and only if) the users table is empty.
   * Meant for a brand new test database. It never overwrites existing data.
   */
  SEED_ON_EMPTY: z.stringbool().default(false),
  /** Where uploaded photos and documents are stored. Ephemeral on containers unless you mount a volume. */
  UPLOAD_DIR: z.string().default("./uploads"),
  PAYMENT_PROVIDER: z.enum(["mock", "mpesa", "daraja"]).default("mock"),
  /** How often to look for expired job offers (seconds). 0 turns the timer off. */
  DISPATCH_INTERVAL_SECONDS: z.coerce.number().int().min(0).default(15),
  MPESA_CONSUMER_KEY: z.string().optional(),
  MPESA_CONSUMER_SECRET: z.string().optional(),
  MPESA_SHORT_CODE: z.string().optional(),
  MPESA_PASSKEY: z.string().optional(),
  MPESA_CALLBACK_URL: z.string().optional(),
  // Daraja (M-Pesa) sandbox. Only used when PAYMENT_PROVIDER=daraja. Never commit real values.
  DARAJA_ENV: z.enum(["sandbox", "production"]).default("sandbox"),
  DARAJA_CONSUMER_KEY: z.string().optional(),
  DARAJA_CONSUMER_SECRET: z.string().optional(),
  DARAJA_SHORT_CODE: z.string().optional(),
  DARAJA_PASSKEY: z.string().optional(),
  DARAJA_CALLBACK_URL: z.string().optional(),
}).superRefine((c, ctx) => {
  if (c.PAYMENT_PROVIDER !== "daraja") return;
  for (const key of ["DARAJA_CONSUMER_KEY", "DARAJA_CONSUMER_SECRET", "DARAJA_SHORT_CODE", "DARAJA_PASSKEY", "DARAJA_CALLBACK_URL"] as const) {
    if (!c[key]) ctx.addIssue({ code: "custom", path: [key], message: `${key} is required when PAYMENT_PROVIDER=daraja` });
  }
});

export type Config = z.infer<typeof ConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = ConfigSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${problems}\n(Copy backend/.env.example to backend/.env)`);
  }
  return parsed.data;
}
