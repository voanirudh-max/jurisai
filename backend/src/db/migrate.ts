import "dotenv/config";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Pool } from "pg";
import { serializeSafeError } from "../logging.js";
import { isCompatibleLegacyMigrationChecksum } from "../migration-checksum.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required to apply migrations.");
  process.exit(1);
}

const pool = new Pool({ connectionString: databaseUrl, max: 1 });
const migrationDirectory = resolve(process.cwd(), "migrations");
const lockId = 1_071_282_024;

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [lockId]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        migration_id text PRIMARY KEY,
        checksum_sha256 char(64) NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = (await readdir(migrationDirectory))
      .filter((file) => /^\d{4}_[a-z0-9_-]+\.sql$/.test(file))
      .sort();

    for (const file of files) {
      const migration = await readFile(resolve(migrationDirectory, file), "utf8");
      const checksum = createHash("sha256").update(migration).digest("hex");
      const migrationId = file.slice(0, -4);
      const [applied] = await client.query<{ checksum_sha256: string }>(
        "select checksum_sha256 from schema_migrations where migration_id = $1",
        [migrationId],
      ).then((result) => result.rows);

      if (applied) {
        if (applied.checksum_sha256.trim() !== checksum) {
          const compatibleLegacy = await isCompatibleLegacyMigrationChecksum(client, migrationId, applied.checksum_sha256);
          if (!compatibleLegacy) throw new Error(`Applied migration ${migrationId} was changed; add a new migration instead.`);
          await client.query("UPDATE schema_migrations SET checksum_sha256=$2 WHERE migration_id=$1", [migrationId, checksum]);
          console.info(`Verified and reconciled the recognized legacy checksum for ${migrationId}`);
        }
        continue;
      }

      await client.query("BEGIN");
      try {
        await client.query(migration);
        await client.query(
          "insert into schema_migrations (migration_id, checksum_sha256) values ($1, $2)",
          [migrationId, checksum],
        );
        await client.query("COMMIT");
        console.info(`Applied ${migrationId}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    await client.query("select pg_advisory_unlock($1)", [lockId]).catch(() => undefined);
    client.release();
    await pool.end();
  }
}

migrate().catch((error: unknown) => {
  console.error("Database migration failed", serializeSafeError(error));
  process.exitCode = 1;
});
