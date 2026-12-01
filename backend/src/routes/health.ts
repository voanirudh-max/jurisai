import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { db } from "../db/index.js";

export async function registerHealthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/health/live", async () => ({ status: "ok" }));

  app.get("/health/ready", async (_request, reply) => {
    try {
      await db.execute(sql`select 1`);
      return { status: "ready", database: "reachable" };
    } catch {
      return reply.code(503).send({ status: "not_ready" });
    }
  });
}
