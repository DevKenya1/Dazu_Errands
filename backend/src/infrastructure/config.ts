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
