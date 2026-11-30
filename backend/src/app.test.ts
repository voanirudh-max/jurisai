import assert from "node:assert/strict";
import { describe, it } from "node:test";
import pino from "pino";
import { createSafeLoggerOptions, serializeSafeError } from "./logging.js";

describe("safe structured logging", () => {
  it("redacts credentials, object paths, payload content, and error details", () => {
    const output: string[] = [];
    const logger = pino({ level: "info", ...createSafeLoggerOptions() }, { write: (line: string) => output.push(line) });

    logger.info({
      req: {
        url: "/download?token=private-query-token&key=org/evidence/file",
        headers: {
          authorization: "Bearer do-not-log-token",
          cookie: "session=private-cookie",
          "x-jurisai-local-dev-secret": "private-dev-secret",
        },
        body: { content: "private-document-body", storageKey: "org/evidence/file", bytes: "private-file-bytes" },
      },
      credentials: { clientSecret: "private-client-secret", token: "private-access-token" },
      attachment: { storageKey: "org/evidence/file", fileContents: "private-file-content" },
    }, "request");
    const err = Object.assign(new Error("private document and bucket/org/evidence/file"), { code: "E_STORAGE" });
    logger.error({ err }, "storage operation failed");

    const serialized = output.join("");
    for (const secret of ["do-not-log-token", "private-cookie", "private-dev-secret", "private-document-body", "org/evidence/file", "private-file-bytes", "private-client-secret", "private-access-token", "bucket/org", "private-query-token", "private-file-content"]) {
      assert.equal(serialized.includes(secret), false, `log leaked ${secret}`);
    }
    assert.match(serialized, /E_STORAGE/);
  });

  it("does not serialize error messages or stacks", () => {
    const error = Object.assign(new Error("path/to/private-file"), { code: "S3Failure" });
    assert.deepEqual(serializeSafeError(error), { type: "Error", message: "[REDACTED]", stack: "[REDACTED]", code: "S3Failure" });
  });
});
