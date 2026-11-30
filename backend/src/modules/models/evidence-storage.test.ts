import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { describe, it } from "node:test";
import { createHash, randomUUID } from "node:crypto";
import type { S3Client } from "@aws-sdk/client-s3";
import { DeleteObjectsCommand, GetObjectCommand, ListObjectVersionsCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createEvidenceStorageDriver, LocalEvidenceStorageDriver, MAX_EVIDENCE_FILE_BYTES, makeEvidenceStorageKey, S3EvidenceStorageDriver, validateEvidenceFile, validateEvidenceStorageEnvironment } from "./evidence-storage.js";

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

  it("uses AWS S3 commands with tenant-prefixed keys and server-side encryption", async () => {
    const calls: unknown[] = [];
    let versionList = 0;
    const mock = {
      send: async (command: unknown) => {
        calls.push(command);
        if (command instanceof GetObjectCommand) return { Body: Readable.from([pdf.subarray(0, 7), pdf.subarray(7)]) };
        if (command instanceof ListObjectVersionsCommand) {
          versionList += 1;
          return versionList === 1
            ? { Versions: [{ Key: command.input.Prefix, VersionId: "version-1" }, { Key: `${command.input.Prefix}-neighbor`, VersionId: "neighbor-version" }], DeleteMarkers: [], IsTruncated: true, NextKeyMarker: `${command.input.Prefix}-neighbor`, NextVersionIdMarker: "neighbor-version" }
            : { Versions: [], DeleteMarkers: [{ Key: command.input.Prefix, VersionId: "delete-marker" }], IsTruncated: false };
        }
        return {};
      },
    } as unknown as Pick<S3Client, "send">;
    const driver = new S3EvidenceStorageDriver(mock, "jurisai-private-test");
    const organizationId = randomUUID();
    const key = makeEvidenceStorageKey(organizationId, randomUUID(), randomUUID());
    await driver.put(key, pdf, "application/pdf");
    const put = calls[0] as PutObjectCommand;
    assert.equal(put.input.Bucket, "jurisai-private-test");
    assert.equal(put.input.Key, key);
    assert.equal(put.input.Key?.split("/")[0], organizationId);
    assert.equal(put.input.ServerSideEncryption, "AES256");
    assert.equal(put.input.ContentLength, pdf.length);
    assert.ok(put.input.Body instanceof Readable);
    assert.deepEqual(await driver.get(key), pdf);
    await driver.delete(key);
    assert.ok(calls[1] instanceof GetObjectCommand);
    assert.ok(calls[2] instanceof ListObjectVersionsCommand);
    assert.ok(calls[3] instanceof DeleteObjectsCommand);
    assert.deepEqual((calls[3] as DeleteObjectsCommand).input.Delete?.Objects, [{ Key: key, VersionId: "version-1" }]);
    assert.ok(calls[4] instanceof ListObjectVersionsCommand);
    assert.ok(calls[5] instanceof DeleteObjectsCommand);
    assert.deepEqual((calls[5] as DeleteObjectsCommand).input.Delete?.Objects, [{ Key: key, VersionId: "delete-marker" }]);
    await assert.rejects(driver.get("../outside"), /invalid_storage_key/);
  });

  it("rejects unsafe or incomplete production storage configuration", () => {
    assert.throws(() => validateEvidenceStorageEnvironment({ NODE_ENV: "production", EVIDENCE_STORAGE_DRIVER: "local" }), /production_requires_s3_storage/);
    assert.throws(() => validateEvidenceStorageEnvironment({ NODE_ENV: "production", EVIDENCE_STORAGE_DRIVER: "s3", AWS_REGION: "ap-south-1" }), /EVIDENCE_S3_BUCKET/);
    assert.throws(() => validateEvidenceStorageEnvironment({ NODE_ENV: "production", EVIDENCE_STORAGE_DRIVER: "s3", EVIDENCE_S3_BUCKET: "private-bucket" }), /AWS_REGION/);
    assert.throws(() => validateEvidenceStorageEnvironment({ NODE_ENV: "production", EVIDENCE_STORAGE_DRIVER: "s3", EVIDENCE_S3_BUCKET: "private-bucket", AWS_REGION: "us-east-1" }), /ap_south_1/);
    assert.deepEqual(validateEvidenceStorageEnvironment({ NODE_ENV: "production", EVIDENCE_STORAGE_DRIVER: "s3", EVIDENCE_S3_BUCKET: "private-bucket", AWS_REGION: "ap-south-1" }), {
      driver: "s3", bucket: "private-bucket", region: "ap-south-1",
    });
    assert.ok(createEvidenceStorageDriver({ NODE_ENV: "test", EVIDENCE_STORAGE_DRIVER: "local" }) instanceof LocalEvidenceStorageDriver);
  });
});
