import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { runCli } from "../src/cli/index.ts";
import {
  CF_OAUTH_DEFAULTS,
  CloudflareClient,
  generatePkcePair,
  isTokenExpiringSoon,
  loadConfig,
  loadOAuthTokens,
  loginWithBrowserPkce,
  loginWithDeviceFlow,
  logoutOAuth,
  resolveValidAuthConfig,
  saveOAuthTokens,
} from "../src/core/index.ts";

describe("core/oauth", () => {
  it("bundles the configured Cloudflare OAuth Client ID and exact scopes by default", async () => {
    assert.equal(CF_OAUTH_DEFAULTS.CLIENT_ID, "bb129fa485d56e71cbb9cec02abfdf03");
    assert.deepEqual(CF_OAUTH_DEFAULTS.SCOPES, [
      "workers-scripts.edit",
      "workers-scripts.admin",
      "workers-kv-storage.write",
      "workers-r2-bucket-item.write",
      "workers-r2.write",
      "account-settings.read",
      "user-details.read",
      "offline_access",
    ]);

    const cfg = await loadConfig({
      cwd: tmpdir(),
      env: {},
      globalConfigPath: "/nonexistent/global.json",
      oauthTokenPath: "/nonexistent/oauth.json",
    });
    assert.equal(cfg.oauth.clientId, "bb129fa485d56e71cbb9cec02abfdf03");
    assert.deepEqual(cfg.oauth.scopes, CF_OAUTH_DEFAULTS.SCOPES);
  });

  it("generates RFC 7636 compliant PKCE S256 verifier and challenge", async () => {
    const pkce = await generatePkcePair();
    assert.equal(pkce.codeChallengeMethod, "S256");
    assert.ok(pkce.codeVerifier.length >= 43);

    const expected = createHash("sha256")
      .update(pkce.codeVerifier)
      .digest("base64url");
    assert.equal(pkce.codeChallenge, expected);
  });

  it("completes full Browser PKCE flow with OIDC discovery, S256 check, and userinfo", async () => {
    const issuer = "https://mock-oauth.example.test";
    let issuedCodeChallenge = "";

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

      if (url === `${issuer}/.well-known/openid-configuration`) {
        return Response.json({
          authorization_endpoint: `${issuer}/custom/auth`,
          token_endpoint: `${issuer}/custom/token`,
          userinfo_endpoint: `${issuer}/custom/userinfo`,
          revocation_endpoint: `${issuer}/custom/revoke`,
        });
      }

      if (url === `${issuer}/custom/token`) {
        const body = new URLSearchParams(String(init?.body ?? ""));
        assert.equal(body.get("grant_type"), "authorization_code");
        assert.equal(body.get("client_id"), "test-client-id");
        assert.equal(body.get("code"), "auth-code-123");

        // Verify PKCE S256 challenge matches verifier
        const verifier = body.get("code_verifier") ?? "";
        const computedChallenge = createHash("sha256").update(verifier).digest("base64url");
        assert.equal(computedChallenge, issuedCodeChallenge);

        return Response.json({
          access_token: "oauth-access-token-xyz",
          refresh_token: "oauth-refresh-token-abc",
          expires_in: 3600,
          scope: "account:read workers:write offline_access",
          token_type: "Bearer",
        });
      }

      if (url === `${issuer}/custom/userinfo`) {
        return Response.json({ email: "dev@example.com" });
      }

      return new Response("Not Found", { status: 404 });
    };

    const tokens = await loginWithBrowserPkce({
      clientId: "test-client-id",
      issuerUrl: issuer,
      redirectUri: "http://127.0.0.1:0/oauth/callback",
      fetchImpl: mockFetch,
      onAuthUrl: async ({ authorizeUrl, redirectUri }) => {
        const parsed = new URL(authorizeUrl);
        assert.equal(parsed.origin + parsed.pathname, `${issuer}/custom/auth`);
        assert.equal(parsed.searchParams.get("client_id"), "test-client-id");
        assert.equal(parsed.searchParams.get("code_challenge_method"), "S256");
        issuedCodeChallenge = parsed.searchParams.get("code_challenge") ?? "";
        const state = parsed.searchParams.get("state") ?? "";

        // Simulate browser redirect back to local callback server
        const callbackUrl = new URL(redirectUri);
        callbackUrl.searchParams.set("code", "auth-code-123");
        callbackUrl.searchParams.set("state", state);
        const cbRes = await fetch(callbackUrl.toString());
        assert.equal(cbRes.status, 200);
        assert.match(await cbRes.text(), /Authentication Successful/);
      },
    });

    assert.equal(tokens.accessToken, "oauth-access-token-xyz");
    assert.equal(tokens.refreshToken, "oauth-refresh-token-abc");
    assert.equal(tokens.userEmail, "dev@example.com");
    assert.ok(tokens.expiresAt);
  });

  it("rejects browser callback when OAuth state does not match (CSRF protection)", async () => {
    const issuer = "https://mock-oauth.example.test";
    const mockFetch: typeof fetch = async () => new Response("Not Found", { status: 404 });

    await assert.rejects(
      () =>
        loginWithBrowserPkce({
          clientId: "test-client-id",
          issuerUrl: issuer,
          redirectUri: "http://127.0.0.1:0/oauth/callback",
          fetchImpl: mockFetch,
          onAuthUrl: async ({ redirectUri }) => {
            const cb = new URL(redirectUri);
            cb.searchParams.set("code", "stolen-code");
            cb.searchParams.set("state", "tampered-state");
            const res = await fetch(cb.toString());
            assert.equal(res.status, 400);
          },
        }),
      /state mismatch/i,
    );
  });

  it("completes Device Authorization Grant flow with polling", async () => {
    const issuer = "https://mock-device.example.test";
    let pollCount = 0;
    let receivedCode = "";

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

      if (url.endsWith("/.well-known/openid-configuration")) {
        return Response.json({
          device_authorization_endpoint: `${issuer}/oauth2/device/auth`,
          token_endpoint: `${issuer}/oauth2/token`,
          userinfo_endpoint: `${issuer}/oauth2/userinfo`,
        });
      }

      if (url === `${issuer}/oauth2/device/auth`) {
        return Response.json({
          device_code: "dev-code-999",
          user_code: "WXYZ-1234",
          verification_uri: `${issuer}/oauth2/device`,
          expires_in: 600,
          interval: 0.05, // fast test interval
        });
      }

      if (url === `${issuer}/oauth2/token`) {
        const body = new URLSearchParams(String(init?.body ?? ""));
        assert.equal(body.get("grant_type"), "urn:ietf:params:oauth:grant-type:device_code");
        pollCount++;
        if (pollCount === 1) {
          return Response.json({ error: "authorization_pending" }, { status: 400 });
        }
        return Response.json({
          access_token: "device-access-token",
          refresh_token: "device-refresh-token",
          expires_in: 1800,
        });
      }

      if (url === `${issuer}/oauth2/userinfo`) {
        return Response.json({ email: "vm-user@example.com" });
      }

      return new Response("Not Found", { status: 404 });
    };

    const tokens = await loginWithDeviceFlow({
      clientId: "device-client",
      issuerUrl: issuer,
      fetchImpl: mockFetch,
      onDeviceCode: (info) => {
        receivedCode = info.userCode;
      },
    });

    assert.equal(receivedCode, "WXYZ-1234");
    assert.equal(pollCount, 2);
    assert.equal(tokens.accessToken, "device-access-token");
    assert.equal(tokens.userEmail, "vm-user@example.com");
  });

  it("silently refreshes expiring OAuth tokens, persists them, and revokes on logout", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "cfdrop-oauth-"));
    const tokenPath = join(tmp, "oauth-tokens.json");
    let revokedToken = "";

    try {
      await saveOAuthTokens(tokenPath, {
        accessToken: "expired-access-token",
        refreshToken: "valid-refresh-token",
        expiresAt: new Date(Date.now() - 10_000).toISOString(),
        clientId: "my-client",
        issuerUrl: "https://mock-refresh.example.test",
        userEmail: "auto@example.com",
        obtainedAt: new Date(Date.now() - 3_600_000).toISOString(),
      });

      const loaded = await loadConfig({
        cwd: tmp,
        env: {},
        globalConfigPath: join(tmp, "none.json"),
        oauthTokenPath: tokenPath,
      });

      assert.equal(loaded.authMode, "oauth");
      assert.equal(loaded.apiToken, "expired-access-token");
      assert.equal(isTokenExpiringSoon(loaded.oauthTokens!), true);

      const mockFetch: typeof fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url.endsWith("/oauth2/token")) {
          const body = new URLSearchParams(String(init?.body ?? ""));
          assert.equal(body.get("grant_type"), "refresh_token");
          assert.equal(body.get("refresh_token"), "valid-refresh-token");
          return Response.json({
            access_token: "fresh-access-token",
            refresh_token: "rotated-refresh-token",
            expires_in: 7200,
          });
        }
        if (url.endsWith("/oauth2/revoke")) {
          const body = new URLSearchParams(String(init?.body ?? ""));
          revokedToken = body.get("token") ?? "";
          return new Response(null, { status: 200 });
        }
        if (url.includes("/accounts?per_page=50")) {
          return Response.json({
            success: true,
            result: [{ id: "acc-discovered", name: "Personal Account" }],
          });
        }
        return new Response("Not Found", { status: 404 });
      };

      await resolveValidAuthConfig(loaded, mockFetch);
      assert.equal(loaded.apiToken, "fresh-access-token");
      assert.equal(loaded.oauthTokens?.refreshToken, "rotated-refresh-token");

      const persisted = await loadOAuthTokens(tokenPath);
      assert.equal(persisted?.accessToken, "fresh-access-token");
      assert.equal(persisted?.userEmail, "auto@example.com");

      // Verify account discovery with token
      const accounts = await CloudflareClient.listAccountsWithToken("fresh-access-token", {
        fetchImpl: mockFetch,
      });
      assert.equal(accounts.length, 1);
      assert.equal(accounts[0]?.id, "acc-discovered");

      // Verify CLI `whoami --json`
      const whoamiOut: string[] = [];
      const whoamiCode = await runCli(["whoami", "--json"], {
        cwd: tmp,
        env: {},
        globalConfigPath: join(tmp, "none.json"),
        oauthTokenPath: tokenPath,
        isTTY: false,
        stdout: (s) => whoamiOut.push(s),
      });
      assert.equal(whoamiCode, 0);
      const whoami = JSON.parse(whoamiOut.join("\n"));
      assert.equal(whoami.authMode, "oauth");
      assert.equal(whoami.userEmail, "auto@example.com");
      assert.equal(whoami.hasRefreshToken, true);

      // Verify logout revokes token and removes local file
      const logoutRes = await logoutOAuth({ tokenPath, fetchImpl: mockFetch });
      assert.equal(logoutRes.revoked, true);
      assert.equal(logoutRes.removedLocalFile, true);
      assert.equal(revokedToken, "rotated-refresh-token");
      assert.equal(await loadOAuthTokens(tokenPath), null);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
