import assert from "node:assert/strict";
import test from "node:test";
import { LOCAL_DEV_FIXTURE, seedLocalDevData } from "./dev/seed-local-dev.js";

test("local seed establishes RLS identity and creates non-owner personas through invitation acceptance", async () => {
  const statements: Array<{ text: string; values?: unknown[] }> = [];
  const client = {
    query: async (text: string, values?: unknown[]) => {
      statements.push({ text, values });
      if (text.includes("SELECT role FROM organization_memberships")) return { rows: [], rowCount: 0 };
      if (text.startsWith("UPDATE workspace_invitations")) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  const pool = { connect: async () => client } as never;
  await seedLocalDevData(pool);

  const organizationInsert = statements.findIndex(({ text }) => text.includes("INSERT INTO organizations"));
  const firstIdentity = statements.findIndex(({ text }) => text.includes("set_config('app.user_subject'"));
  assert.ok(firstIdentity >= 0 && firstIdentity < organizationInsert, "RLS subject must be set before organization insert");
  assert.equal(statements.some(({ text, values }) => text.includes("INSERT INTO organization_memberships") && values?.[1] === LOCAL_DEV_FIXTURE.editor && text.includes("VALUES ($1,$2,'owner')")), false);
  for (const persona of [LOCAL_DEV_FIXTURE.editor, LOCAL_DEV_FIXTURE.reviewer, LOCAL_DEV_FIXTURE.viewer]) {
    const invitationIndex = statements.findIndex(({ text, values }) => text.includes("INSERT INTO workspace_invitations") && values?.some((value) => typeof value === "string" && value.includes(persona)));
    assert.ok(invitationIndex >= 0, `${persona} should be invited by the seeded owner`);
    const acceptIndex = statements.findIndex(({ text, values }, index) => index > invitationIndex && text.startsWith("UPDATE workspace_invitations") && values?.[1] === persona);
    assert.ok(acceptIndex > invitationIndex, `${persona} should accept their local invitation`);
    const memberInsert = statements.findIndex(({ text, values }, index) => index > acceptIndex && text.includes("INSERT INTO organization_memberships") && values?.[1] === persona);
    assert.ok(memberInsert > acceptIndex, `${persona} should join only after accepting`);
    const acceptedIdentity = statements.slice(invitationIndex + 1, acceptIndex).filter(({ text, values }) => text.includes("set_config('app.user_subject'") && values?.[0] === persona).at(-1);
    assert.ok(acceptedIdentity, `${persona} should be the active RLS identity when accepting`);
  }
  assert.equal(statements.at(-1)?.text, "COMMIT");
});
