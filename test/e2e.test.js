import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CLI = new URL("../dist/cli.js", import.meta.url).pathname;
const ROOT = new URL("..", import.meta.url).pathname;
const AS_OF = ["--as-of", "2026-11-30"];

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: "utf8",
    timeout: 30000,
  });
}

function scratch() {
  return mkdtempSync(join(tmpdir(), "phpfleet-e2e-"));
}

const MIXED = JSON.stringify({
  version: 1,
  fleet: "e2e synthetic",
  sites: [
    { site: "shop.example.test", php: "8.4.28", distro: "debian-12" },
    {
      site: "blog.example.test",
      php: "8.2.36",
      distro: "debian-12",
      plugins: ["contact-form-7"],
    },
    { site: "old.example.test", php: "8.1.34" },
    { site: "intra.example.test", php: "8.1.34", distro: "ubuntu-22.04" },
    { site: "arch.example.test", php: "7.4.33" },
  ],
});

test("e2e: audit mixed fixture prints all five verdicts and exits 1", () => {
  const dir = scratch();
  const manifest = join(dir, "fleet.json");
  writeFileSync(manifest, MIXED);
  const r = run(["audit", manifest, ...AS_OF], dir);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  for (const v of ["OK", "EOL-SOON", "EOL", "BACKPORT-COVERED"]) {
    assert.ok(r.stdout.includes(v), `missing verdict ${v}`);
  }
  assert.match(r.stdout, /31/); // days left for the 8.2 site
  assert.match(r.stdout, /Contact Form 7/); // plugin finding
  assert.match(r.stdout, /does not probe the live site/);
});

test("e2e: audit --json is valid JSON with summary and warnings", () => {
  const dir = scratch();
  const manifest = join(dir, "fleet.json");
  writeFileSync(manifest, MIXED);
  const r = run(["audit", manifest, ...AS_OF, "--json"], dir);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.tool, "phpfleet");
  assert.equal(report.summary.total, 5);
  assert.equal(report.summary.eol, 2);
  assert.equal(report.summary.backportCovered, 1);
  assert.equal(report.summary.pluginBlocked, 1);
  assert.equal(report.snapshotVerified, "2026-11-30");
});

test("e2e: check prints one line and exits 1 on an EOL fleet, 0 on a clean one", () => {
  const dir = scratch();
  const bad = join(dir, "bad.json");
  writeFileSync(bad, MIXED);
  const r1 = run(["check", bad, ...AS_OF], dir);
  assert.equal(r1.status, 1);
  assert.match(r1.stdout, /phpfleet check: 5 site\(s\), 2 EOL/);
  const good = join(dir, "good.json");
  writeFileSync(
    good,
    JSON.stringify({ version: 1, sites: [{ site: "a", php: "8.4.28" }] }),
  );
  const r2 = run(["check", good, ...AS_OF], dir);
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /0 EOL/);
});

test("e2e: unknown-version fleet exits 0 (UNKNOWN never fails the gate)", () => {
  const r = run(
    ["audit", "examples/fleet-unknown/manifest.json", ...AS_OF],
    ROOT,
  );
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /UNKNOWN/);
});

test("e2e: init scaffolds manifest + config and refuses to overwrite", () => {
  const dir = scratch();
  const r1 = run(["init", dir], dir);
  assert.equal(r1.status, 0, r1.stdout + r1.stderr);
  assert.ok(existsSync(join(dir, "phpfleet.json")));
  assert.ok(existsSync(join(dir, "phpfleet.config.json")));
  const manifest = JSON.parse(readFileSync(join(dir, "phpfleet.json"), "utf8"));
  assert.equal(manifest.version, 1);
  assert.equal(manifest.sites.length, 3);
  const r2 = run(["audit", join(dir, "phpfleet.json"), ...AS_OF], dir);
  assert.equal(r2.status, 1); // the sample fleet has an 8.2 and a 7.4 site
  const r3 = run(["init", dir], dir);
  assert.equal(r3.status, 2);
  assert.match(r3.stderr, /refusing to overwrite/);
});

test("e2e: diff flags a newly-EOL site as a regression (exit 1)", () => {
  const dir = scratch();
  const manifest = join(dir, "fleet.json");
  writeFileSync(
    manifest,
    JSON.stringify({ version: 1, sites: [{ site: "a", php: "8.2.36" }] }),
  );
  const base = run(["audit", manifest, ...AS_OF, "--json"], dir);
  assert.equal(base.status, 0); // EOL-SOON only: no EOL site yet
  writeFileSync(join(dir, "baseline.json"), base.stdout);
  const r = run(
    [
      "diff",
      "--baseline",
      join(dir, "baseline.json"),
      manifest,
      "--as-of",
      "2027-01-05",
    ],
    dir,
  );
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /REGRESSION/);
  assert.match(r.stdout, /Was EOL-SOON, now EOL/);
});

test("e2e: diff with no changes exits 0", () => {
  const dir = scratch();
  const manifest = join(dir, "fleet.json");
  writeFileSync(
    manifest,
    JSON.stringify({ version: 1, sites: [{ site: "a", php: "8.4.28" }] }),
  );
  const base = run(["audit", manifest, ...AS_OF, "--json"], dir);
  writeFileSync(join(dir, "baseline.json"), base.stdout);
  const r = run(
    ["diff", "--baseline", join(dir, "baseline.json"), manifest, ...AS_OF],
    dir,
  );
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /no changes/);
});

test("e2e: explain prints the calendar, backports, and wp-signal correction", () => {
  const r = run(["explain"], ROOT);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /2026-12-31/);
  assert.match(r.stdout, /2028-06-30/);
  assert.match(r.stdout, /404/);
  const r2 = run(["explain", "bogus-topic"], ROOT);
  assert.equal(r2.status, 2);
  assert.match(r2.stderr, /Unknown explain topic/);
});

test("e2e: bad manifest, missing file, and bad date all exit 2", () => {
  const dir = scratch();
  const bad = join(dir, "bad.json");
  writeFileSync(bad, JSON.stringify({ version: 1, sites: [{ site: "a" }] }));
  const r1 = run(["audit", bad, ...AS_OF], dir);
  assert.equal(r1.status, 2);
  assert.match(r1.stderr, /needs a non-empty string "php"/);
  const r2 = run(["audit", join(dir, "missing.json"), ...AS_OF], dir);
  assert.equal(r2.status, 2);
  assert.match(r2.stderr, /Cannot read/);
  const good = join(dir, "good.json");
  writeFileSync(
    good,
    JSON.stringify({ version: 1, sites: [{ site: "a", php: "8.4.28" }] }),
  );
  const r3 = run(["audit", good, "--as-of", "not-a-date"], dir);
  assert.equal(r3.status, 2);
  assert.match(r3.stderr, /--as-of needs a valid date/);
});

test("e2e: config override adds a plugin floor", () => {
  const dir = scratch();
  const manifest = join(dir, "fleet.json");
  writeFileSync(
    manifest,
    JSON.stringify({
      version: 1,
      sites: [{ site: "a", php: "8.2.36", plugins: ["internal-forms"] }],
    }),
  );
  const config = join(dir, "cfg.json");
  writeFileSync(
    config,
    JSON.stringify({
      pluginFloors: {
        "internal-forms": {
          minPhp: "8.3",
          name: "Internal Forms",
          since: "v3 (2026)",
          status: "shipped",
        },
      },
    }),
  );
  const r = run(["audit", manifest, ...AS_OF, "--config", config], dir);
  assert.equal(r.status, 0, r.stdout + r.stderr); // plugin block warns; only EOL fails the gate
  assert.match(r.stdout, /Internal Forms/);
  assert.match(r.stdout, /8\.3/);
});

test("e2e: audit of the 120-site synthetic fleet finishes fast", () => {
  const dir = scratch();
  const sites = Array.from({ length: 120 }, (_, i) => ({
    site: `site-${String(i).padStart(3, "0")}.example.test`,
    php: ["8.4.28", "8.3.37", "8.2.36", "8.1.34", "7.4.33"][i % 5],
    distro: i % 3 === 0 ? "debian-12" : undefined,
  }));
  const manifest = join(dir, "fleet.json");
  writeFileSync(manifest, JSON.stringify({ version: 1, sites }));
  const start = Date.now();
  const r = run(["audit", manifest, ...AS_OF, "--json"], dir);
  const ms = Date.now() - start;
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.summary.total, 120);
  assert.ok(ms < 5000, `audit took ${ms}ms`);
});

test("e2e: --version and --help work", () => {
  const r1 = run(["--version"], ROOT);
  assert.equal(r1.status, 0);
  assert.match(r1.stdout, /phpfleet 0\.1\.0/);
  const r2 = run(["--help"], ROOT);
  assert.equal(r2.status, 0);
  assert.match(r2.stdout, /Usage:/);
});
