import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import Fastify from "fastify";
import { registerHealthRoutes } from "./routes/health.js";
import { registerWorkspaceRoutes } from "./routes/workspaces.js";
import { createSafeLoggerOptions } from "./logging.js";

const allowedOrigins = (process.env.WEB_ORIGINS ?? "http://localhost:3000")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

export function buildApp() {
  const app = Fastify({
    bodyLimit: 1_048_576,
    logger: createSafeLoggerOptions(),
  });

  app.decorateRequest("principal", null);
  app.register(helmet);
  app.register(cors, {
    credentials: false,
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) callback(null, true);
      else callback(new Error("Origin not allowed"), false);
    },
  });
  app.register(rateLimit, { max: 120, timeWindow: "1 minute" });
  app.register(multipart, { limits: { files: 1, fields: 0, fileSize: 10 * 1024 * 1024 } });
  app.register(registerHealthRoutes);
  app.register(registerWorkspaceRoutes);

  return app;
}
