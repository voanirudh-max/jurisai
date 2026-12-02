import assert from "node:assert/strict";
import test from "node:test";
import { isCompatibleLegacyMigrationChecksum } from "./migration-checksum.js";

const legacyInvitationChecksum = "f6381096dcc325658035e09d50aac82c8dd2bff0563a4c553413ba72da0c6d67";

test("migration runner only reconciles the recognized invitation checksum after catalog verification", async () => {
  let queryCount = 0;
  const completeCatalog = {
    query: async () => {
      queryCount += 1;
      return { rows: [{ compatible: true }] };
    },
  } as never;
  assert.equal(await isCompatibleLegacyMigrationChecksum(completeCatalog, "0007_workspace_invitations", legacyInvitationChecksum), true);
  assert.equal(queryCount, 1);

  const incompleteCatalog = { query: async () => ({ rows: [{ compatible: false }] }) } as never;
  assert.equal(await isCompatibleLegacyMigrationChecksum(incompleteCatalog, "0007_workspace_invitations", legacyInvitationChecksum), false);
  assert.equal(await isCompatibleLegacyMigrationChecksum(completeCatalog, "0007_workspace_invitations", "unknown-checksum"), false);
  assert.equal(await isCompatibleLegacyMigrationChecksum(completeCatalog, "0006_other_migration", legacyInvitationChecksum), false);
  assert.equal(queryCount, 1);
});
