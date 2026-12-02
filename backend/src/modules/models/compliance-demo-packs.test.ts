import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COMPLIANCE_DEMO_PACKS, createComplianceDemoPack } from "./compliance-demo-packs.js";

describe("EU AI Act compliance demo packs", () => {
  it("offers the three source-mapped template families with a deliberate review gap in the GPAI pack", async () => {
    assert.deepEqual(COMPLIANCE_DEMO_PACKS.map(({ id }) => id), ["gpai-annex-xi", "annex-xii-downstream", "annex-iv-high-risk"]);
    assert.match(COMPLIANCE_DEMO_PACKS[0]!.title, /Article|Art\. 53/);
    assert.match(COMPLIANCE_DEMO_PACKS[1]!.title, /Annex XII/);
    assert.match(COMPLIANCE_DEMO_PACKS[2]!.title, /Annex IV/);
    const previous = process.env.LOCAL_DEV_AUTH;
    process.env.LOCAL_DEV_AUTH = "false";
    try { await assert.rejects(createComplianceDemoPack("local-dev-owner", "gpai-annex-xi"), /demo_pack_local_auth_required/); }
    finally { if (previous === undefined) delete process.env.LOCAL_DEV_AUTH; else process.env.LOCAL_DEV_AUTH = previous; }
  });
});
