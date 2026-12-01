export const LOG_REDACT_PATHS = [
  "req.headers.authorization", "req.headers.cookie", "req.headers.x-jurisai-identity-token",
  "req.headers.x-jurisai-local-dev-secret", "req.headers.x-api-key", "req.headers.proxy-authorization",
  "req.headers.x-amz-security-token", "res.headers.set-cookie", "*.token", "*.secret",
  "*.password", "*.clientSecret", "*.client_secret", "*.storageKey", "*.storage_key",
  "*.storagePath", "*.storage_path", "*.key", "*.Key", "*.path", "*.bytes",
  "*.fileContents", "*.file_contents", "*.sourceValue", "*.source_value", "*.content",
];

export function serializeSafeError(error: unknown) {
  if (!error || typeof error !== "object") return { type: "Error", message: "[REDACTED]", stack: "[REDACTED]" };
  const candidate = error as { name?: unknown; code?: unknown };
  return {
    type: typeof candidate.name === "string" ? candidate.name.slice(0, 80) : "Error",
    message: "[REDACTED]",
    stack: "[REDACTED]",
    ...(typeof candidate.code === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(candidate.code) ? { code: candidate.code } : {}),
  };
}

export function serializeSafeRequest(request: unknown) {
  if (!request || typeof request !== "object") return {};
  const candidate = request as {
    id?: unknown; method?: unknown; hostname?: unknown; remoteAddress?: unknown; remotePort?: unknown; headers?: unknown;
  };
  return {
    ...(typeof candidate.id === "string" || typeof candidate.id === "number" ? { id: candidate.id } : {}),
    ...(typeof candidate.method === "string" ? { method: candidate.method } : {}),
    ...(typeof candidate.hostname === "string" ? { hostname: candidate.hostname } : {}),
    ...(typeof candidate.remoteAddress === "string" ? { remoteAddress: candidate.remoteAddress } : {}),
    ...(typeof candidate.remotePort === "number" ? { remotePort: candidate.remotePort } : {}),
    ...(candidate.headers && typeof candidate.headers === "object" ? { headers: candidate.headers } : {}),
  };
}

export function createSafeLoggerOptions() {
  return {
    redact: { paths: LOG_REDACT_PATHS, censor: "[REDACTED]" },
    serializers: { req: serializeSafeRequest, err: serializeSafeError },
  };
}
