import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("workspace demo exposes the three packs, local persona names, and four-step walkthrough", async () => {
  const [picker, page, walkthrough, demoPage, browserDemo] = await Promise.all([
    readFile(new URL("../app/workspace/demo-pack-picker.js", import.meta.url), "utf8"),
    readFile(new URL("../app/workspace/page.js", import.meta.url), "utf8"),
    readFile(new URL("../app/workspace/demo-walkthrough.js", import.meta.url), "utf8"),
    readFile(new URL("../app/workspace/demo/page.js", import.meta.url), "utf8"),
    readFile(new URL("../app/workspace/demo/synthetic-review-demo.js", import.meta.url), "utf8"),
  ]);
  assert.match(picker, /Article 53/);
  assert.match(page, /Lead AI Engineer/);
  assert.match(walkthrough, /Demo Walkthrough/);
  assert.match(picker, /annex-xii-downstream/);
  assert.match(picker, /annex-iv-high-risk/);
  assert.match(walkthrough, /Quorum Sign-Off/);
  assert.match(walkthrough, /Export Evidence Manifest/);
  assert.match(demoPage, /NEXT_PUBLIC_DEMO_MODE/);
  assert.match(browserDemo, /annex-xii-downstream/);
  assert.match(browserDemo, /annex-iv-high-risk/);
  assert.match(browserDemo, /bias_detection_methodology/);
});
