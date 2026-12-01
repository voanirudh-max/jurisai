import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { localDevAuthEnabled, localDevAuthSafetyError, validLocalDevSecret } from "./local-dev.js";
import { authenticate } from "./cognito.js";

const secret = "local-development-only-secret-0123456789";

describe("local development authentication guard", () => {
  it("rejects local auth in production and explicit production environments", () => {
    assert.match(localDevAuthSafetyError({ LOCAL_DEV_AUTH: "true", LOCAL_DEV_AUTH_SECRET: secret, AUTH_SECRET: secret, NODE_ENV: "production" }) ?? "", /production environment/);
    assert.match(localDevAuthSafetyError({ LOCAL_DEV_AUTH: "true", LOCAL_DEV_AUTH_SECRET: secret, AUTH_SECRET: secret, NODE_ENV: "development", VERCEL_ENV: "production" }) ?? "", /production environment/);
    assert.match(localDevAuthSafetyError({ LOCAL_DEV_AUTH: "true", LOCAL_DEV_AUTH_SECRET: secret, AUTH_SECRET: secret, NODE_ENV: "development", PRODUCTION: "true" }) ?? "", /production environment/);
  });

  it("requires a strong local-only secret, compares it safely, and leaves auth disabled by default", () => {
    assert.equal(localDevAuthSafetyError({ LOCAL_DEV_AUTH: "true", NODE_ENV: "development" })?.includes("SECRET"), true);
    assert.equal(localDevAuthSafetyError({ NODE_ENV: "development" }), null);
    assert.equal(localDevAuthEnabled({ NODE_ENV: "development" }), false);
    assert.equal(validLocalDevSecret(secret, secret), true);
    assert.equal(validLocalDevSecret(`${secret}x`, secret), false);
  });

  it("keeps the default Cognito fail-closed behavior when local auth is off", async () => {
    const sent: { status?: number; body?: unknown } = {};
    const reply = { code(status: number) { sent.status = status; return this; }, send(body: unknown) { sent.body = body; return this; } };
    await authenticate({ headers: { authorization: "Bearer ignored" } } as never, reply as never);
    assert.equal(sent.status, 503);
    assert.deepEqual(sent.body, { error: "identity_provider_not_configured" });
  });
});
