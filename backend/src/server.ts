import "dotenv/config";
import { z } from "zod";
import { pool } from "./db/index.js";
import { buildApp } from "./app.js";
import { validateEvidenceStorageEnvironment } from "./modules/models/evidence-storage.js";

const config = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().url(),
  COGNITO_USER_POOL_ID: z.string().optional(),
  COGNITO_CLIENT_ID: z.string().optional(),
  EVIDENCE_STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  EVIDENCE_STORAGE_ROOT: z.string().optional(),
  EVIDENCE_S3_BUCKET: z.string().optional(),
  AWS_REGION: z.string().optional(),
}).superRefine((values, context) => {
  const poolAndClientConfigured = values.COGNITO_USER_POOL_ID && values.COGNITO_CLIENT_ID;
  if (values.NODE_ENV === "production" && !poolAndClientConfigured) {
    context.addIssue({ code: "custom", path: ["COGNITO_USER_POOL_ID"], message: "Cognito user pool and client are required in production" });
  }
  if (Boolean(values.COGNITO_USER_POOL_ID) !== Boolean(values.COGNITO_CLIENT_ID)) {
    context.addIssue({ code: "custom", path: ["COGNITO_CLIENT_ID"], message: "Configure both Cognito values or leave both empty" });
  }
  try {
    validateEvidenceStorageEnvironment(values);
  } catch (error) {
    context.addIssue({ code: "custom", path: ["EVIDENCE_STORAGE_DRIVER"], message: error instanceof Error ? error.message : "Invalid evidence storage configuration" });
  }
});

const parsed = config.safeParse(process.env);
if (!parsed.success) {
  console.error("Invalid backend configuration", parsed.error.issues.map(({ path, message }) => ({ path, message })));
  process.exit(1);
}

const app = buildApp();
const { HOST, PORT } = parsed.data;

try {
  await app.listen({ host: HOST, port: PORT });
} catch (error) {
  app.log.error({ err: error }, "Backend failed to start");
  await pool.end();
  process.exit(1);
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "Shutting down backend");
  await app.close();
  await pool.end();
  process.exit(0);
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
