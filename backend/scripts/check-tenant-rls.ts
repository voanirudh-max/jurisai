import "dotenv/config";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { serializeSafeError } from "../src/logging.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required. Set it in backend/.env to your local development database.");
}

const parsedUrl = new URL(databaseUrl);
const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
const localDatabases = new Set(["jurisai_dev", "jurisai_test"]);
const databaseName = decodeURIComponent(parsedUrl.pathname.replace(/^\//, ""));
if (!localHosts.has(parsedUrl.hostname) || !localDatabases.has(databaseName)) {
  throw new Error("Safety stop: db:check-rls only runs against local jurisai_dev or jurisai_test databases.");
}

const pool = new Pool({ connectionString: databaseUrl, max: 1, connectionTimeoutMillis: 5_000 });
try {
  const sql = await readFile(new URL("./check-tenant-rls.sql", import.meta.url), "utf8");
  await pool.query(sql);
  console.info("Tenant isolation checks passed. All fixture data was rolled back.");
} catch (error) {
  console.error("Tenant isolation check failed:", serializeSafeError(error));
  process.exitCode = 1;
} finally {
  await pool.end();
}
