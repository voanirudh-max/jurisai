import { Pool } from "pg";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgTransaction } from "drizzle-orm/node-postgres";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import * as schema from "./schema.js";

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

export const db = drizzle(pool, { schema });

type DatabaseTransaction = NodePgTransaction<
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

export async function withUserContext<T>(
  userSubject: string,
  operation: (tx: DatabaseTransaction) => Promise<T>,
  verifiedEmail?: string,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.user_subject', ${userSubject}, true)`,
    );
    if (verifiedEmail) {
      await tx.execute(
        sql`select set_config('app.user_email', ${verifiedEmail}, true)`,
      );
    }
    return operation(tx);
  });
}
