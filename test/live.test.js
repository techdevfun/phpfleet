import test from "node:test";
import assert from "node:assert/strict";

// Live smoke tests: real network, soft-skip on 403/429/network failure.
// They never assert a hard 404 on the org repo: after the flip that repo
// exists, so the check accepts 404 OR 200 (same pattern as proofcheck).

function isSoftSkip(res) {
  return res === null || res.status === 403 || res.status === 429;
}

async function get(url, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: ctrl.signal,
      headers: { "user-agent": "phpfleet-live-test/0.1.0" },
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

test("live: php.net supported-versions page is reachable and lists PHP 8.2 EOL 31 Dec 2026", async () => {
  const res = await get("https://www.php.net/supported-versions.php");
  if (isSoftSkip(res)) {
    test.skip("php.net unavailable (network/403/429) - soft skip");
    return;
  }
  assert.ok(res, "no response from php.net");
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.match(text, /8\.2/);
  assert.match(text, /31 Dec 2026/);
});

test("live: WordPress.org version-check API answers and carries no is_secure field", async () => {
  const res = await get(
    "https://api.wordpress.org/core/version-check/1.7/?version=6.9&php_version=8.1.0&locale=en_US",
  );
  if (isSoftSkip(res)) {
    test.skip("api.wordpress.org unavailable (network/403/429) - soft skip");
    return;
  }
  assert.ok(res, "no response from api.wordpress.org");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(Array.isArray(body.offers), "expected an offers array");
  assert.ok(!("is_secure" in body), "is_secure field unexpectedly present");
});

test("live: npm phpfleet is still unclaimed (404)", async () => {
  const res = await get("https://registry.npmjs.org/phpfleet");
  if (isSoftSkip(res)) {
    test.skip("npm registry unavailable (network/403/429) - soft skip");
    return;
  }
  assert.ok(res, "no response from npm registry");
  assert.equal(res.status, 404);
});

test("live: org repo techdevfun/phpfleet is 404 or 200 (green after flip)", async () => {
  const res = await get("https://api.github.com/repos/techdevfun/phpfleet");
  if (isSoftSkip(res)) {
    test.skip("api.github.com unavailable (network/403/429) - soft skip");
    return;
  }
  assert.ok(res, "no response from api.github.com");
  assert.ok(
    res.status === 404 || res.status === 200,
    `unexpected status ${res.status}`,
  );
});
