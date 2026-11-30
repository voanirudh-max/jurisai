import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { LocalEvidenceStorageDriver, MAX_EVIDENCE_FILE_BYTES, makeEvidenceStorageKey, validateEvidenceFile } from "./evidence-storage.js";

const pdf = Buffer.from("%PDF-1.7\nsynthetic evidence\n");

describe("private evidence storage", () => {
  it("validates MIME, size, content signature, and calculates SHA-256", () => {
    const result = validateEvidenceFile(" evidence.pdf ", "application/pdf", pdf);
    assert.equal(result.fileName, "evidence.pdf");
    assert.equal(result.byteSize, pdf.length);
    assert.equal(result.sha256, createHash("sha256").update(pdf).digest("hex"));
    assert.throws(() => validateEvidenceFile("../escape.pdf", "application/pdf", pdf), /invalid_file_name/);
    assert.throws(() => validateEvidenceFile("wrong.pdf", "application/pdf", Buffer.from("not a pdf")), /file_content_type_mismatch/);
    assert.throws(() => validateEvidenceFile("evidence.exe", "application/octet-stream", pdf), /unsupported_file_type/);
    assert.throws(() => validateEvidenceFile("large.pdf", "application/pdf", Buffer.alloc(MAX_EVIDENCE_FILE_BYTES + 1)), /invalid_file_size/);
  });

  it("stores and retrieves tenant-scoped objects and rejects traversal keys", async () => {
    const root = await mkdtemp(join(tmpdir(), "jurisai-evidence-"));
    try {
      const driver = new LocalEvidenceStorageDriver(root);
      const key = makeEvidenceStorageKey(randomUUID(), randomUUID(), randomUUID());
      await driver.put(key, pdf, "application/pdf");
      assert.deepEqual(await driver.get(key), pdf);
      await assert.rejects(driver.get("../../etc/passwd"), /invalid_storage_key/);
      await driver.delete(key);
      await assert.rejects(driver.get(key));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
