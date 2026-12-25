import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  PENDING_SIGN_IN_KEY,
  savePendingSignIn,
  takeAnsweredSignIn,
} from "../src/web/pending-sign-in.ts";
import type { PendingSignIn } from "../src/web/pending-sign-in.ts";

const pending: PendingSignIn = {
  state: "s",
  codeVerifier: "v",
  redirectUri: "https://cfdrop.example/api/auth/oauth/callback",
  clientId: "c",
  returnTo: "/ja/",
  startedAt: 1_000,
};

describe("web/pending-sign-in", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    Object.assign(globalThis, {
      window: {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => void store.set(key, value),
          removeItem: (key: string) => void store.delete(key),
        },
      },
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "window");
  });

  it("keeps waiting until the callback page has answered, and is taken once", () => {
    assert.equal(takeAnsweredSignIn(2_000), null);
    savePendingSignIn(pending);
    assert.equal(takeAnsweredSignIn(2_000), null);
    assert.ok(store.has(PENDING_SIGN_IN_KEY));

    savePendingSignIn({ ...pending, answer: { code: "abc" } });
    assert.equal(takeAnsweredSignIn(2_000)?.answer?.code, "abc");
    assert.equal(takeAnsweredSignIn(2_000), null);
  });

  it("drops an old answer", () => {
    savePendingSignIn({ ...pending, answer: { code: "abc" } });
    assert.equal(takeAnsweredSignIn(1_000 + 11 * 60_000), null);
    assert.equal(store.size, 0);
  });
});
