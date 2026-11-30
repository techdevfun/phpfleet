import test from "node:test";
import assert from "node:assert/strict";
import {
  compareBranches,
  daysBetween,
  parseBranch,
  verdictFor,
  loadCalendar,
  loadBackports,
  loadPluginFloors,
} from "../dist/calendar.js";
import { validateManifest } from "../dist/manifest.js";
import { auditFleet } from "../dist/report.js";
import { diffAgainstBaseline, isRegression } from "../dist/diff.js";
import { explainText } from "../dist/explain.js";

const AS_OF = "2026-11-30";

test("parseBranch handles plain, patch, and distro version strings", () => {
  assert.equal(parseBranch("8.2.36"), "8.2");
  assert.equal(parseBranch("8.1.2-1ubuntu2.18"), "8.1");
  assert.equal(parseBranch("8.2.36-1~deb12u1"), "8.2");
  assert.equal(parseBranch("PHP 8.1.2"), "8.1");
  assert.equal(parseBranch("8.4"), "8.4");
  assert.equal(parseBranch("n/a"), null);
  assert.equal(parseBranch(""), null);
});

test("compareBranches orders branches numerically, not lexically", () => {
  assert.equal(compareBranches("8.2", "8.3"), -1);
  assert.equal(compareBranches("8.3", "8.2"), 1);
  assert.equal(compareBranches("8.2", "8.2"), 0);
  assert.equal(compareBranches("7.4", "8.1"), -1);
  assert.equal(compareBranches("8.10", "8.2"), 1);
});

test("daysBetween counts whole UTC days", () => {
  assert.equal(daysBetween("2026-11-30", "2026-12-31"), 31);
  assert.equal(daysBetween("2026-12-31", "2026-11-30"), -31);
  assert.equal(daysBetween("2026-11-30", "2026-11-30"), 0);
});

test("calendar snapshot covers 5.6 to 8.6 with php.net dates", () => {
  const cal = loadCalendar();
  const byBranch = new Map(cal.map((b) => [b.branch, b]));
  assert.equal(byBranch.get("8.2")?.securityUntil, "2026-12-31");
  assert.equal(byBranch.get("8.3")?.securityUntil, "2027-12-31");
  assert.equal(byBranch.get("8.6")?.securityUntil, "2030-12-31");
  assert.equal(byBranch.get("8.1")?.securityUntil, "2025-12-31");
  assert.equal(byBranch.get("7.4")?.securityUntil, "2022-11-28");
  assert.equal(byBranch.get("5.6")?.securityUntil, "2018-12-31");
  assert.ok(cal.length >= 12);
});

test("backport table has the verified distro rows", () => {
  const rows = loadBackports();
  const find = (d, b) => rows.find((r) => r.distro === d && r.branch === b);
  assert.equal(find("debian-12", "8.2")?.coverageUntil, "2028-06-30");
  assert.equal(find("rhel-9", "8.2")?.coverageUntil, "2029-05-31");
  assert.equal(find("ubuntu-22.04", "8.1")?.coverageUntil, "2027-04-30");
  assert.equal(find("debian-11", "7.4")?.coverageUntil, "2026-08-31");
  assert.equal(find("sury", "8.1")?.coverageUntil, null);
});

test("plugin floor table: CF7 shipped 8.3, WooCommerce planned 8.1", () => {
  const floors = loadPluginFloors();
  const cf7 = floors.find((p) => p.slug === "contact-form-7");
  assert.equal(cf7?.minPhp, "8.3");
  assert.equal(cf7?.status, "shipped");
  const woo = floors.find((p) => p.slug === "woocommerce");
  assert.equal(woo?.minPhp, "8.1");
  assert.equal(woo?.status, "planned");
});

test("verdict: 8.4 is OK with days to EOL", () => {
  const r = verdictFor({ site: "a", php: "8.4.28" }, AS_OF);
  assert.equal(r.verdict, "OK");
  assert.equal(r.daysToEol, daysBetween(AS_OF, "2028-12-31"));
  assert.equal(r.eolDate, "2028-12-31");
});

test("verdict: 8.2 is EOL-SOON with 31 days left on 2026-11-30", () => {
  const r = verdictFor({ site: "a", php: "8.2.36" }, AS_OF);
  assert.equal(r.verdict, "EOL-SOON");
  assert.equal(r.daysToEol, 31);
});

test("verdict: 8.2 is EOL the day after support ends", () => {
  const r = verdictFor({ site: "a", php: "8.2.36" }, "2027-01-01");
  assert.equal(r.verdict, "EOL");
  assert.equal(r.daysToEol, -1);
});

test("verdict: 8.1 with no distro is EOL", () => {
  const r = verdictFor({ site: "a", php: "8.1.34" }, AS_OF);
  assert.equal(r.verdict, "EOL");
  assert.match(r.note, /no backport coverage/);
});

test("verdict: 8.1 on Ubuntu 22.04 is BACKPORT-COVERED until 2027-04-30", () => {
  const r = verdictFor(
    { site: "a", php: "8.1.34", distro: "ubuntu-22.04" },
    AS_OF,
  );
  assert.equal(r.verdict, "BACKPORT-COVERED");
  assert.equal(r.coverageUntil, "2027-04-30");
  assert.match(r.note, /2027-04-30/);
});

test("verdict: 8.2 on Debian 12 is BACKPORT-COVERED until 2028-06-30", () => {
  const r = verdictFor(
    { site: "a", php: "8.2.36", distro: "debian-12" },
    "2027-01-05",
  );
  assert.equal(r.verdict, "BACKPORT-COVERED");
  assert.equal(r.coverageUntil, "2028-06-30");
});

test("verdict: 7.4 on Debian 11 is BACKPORT-COVERED on 2026-07-15 (LTS ran to 2026-08-31)", () => {
  const r = verdictFor(
    { site: "a", php: "7.4.33", distro: "debian-11" },
    "2026-07-15",
  );
  assert.equal(r.verdict, "BACKPORT-COVERED");
  assert.equal(r.coverageUntil, "2026-08-31");
});

test("verdict: backport coverage includes its end date (as-of == coverageUntil)", () => {
  const r = verdictFor(
    { site: "a", php: "7.4.33", distro: "debian-11" },
    "2026-08-31",
  );
  assert.equal(r.verdict, "BACKPORT-COVERED");
  assert.equal(r.coverageUntil, "2026-08-31");
  const dayAfter = verdictFor(
    { site: "a", php: "7.4.33", distro: "debian-11" },
    "2026-09-01",
  );
  assert.equal(dayAfter.verdict, "EOL");
});

test("verdict: expired backport coverage is EOL, and the note says when", () => {
  const r = verdictFor(
    { site: "a", php: "7.4.33", distro: "debian-11" },
    AS_OF,
  );
  assert.equal(r.verdict, "EOL");
  assert.match(r.note, /2026-08-31/);
});

test("verdict: Sury backport has no end date, still BACKPORT-COVERED with a warning", () => {
  const r = verdictFor({ site: "a", php: "8.1.34", distro: "sury" }, AS_OF);
  assert.equal(r.verdict, "BACKPORT-COVERED");
  assert.equal(r.coverageUntil, null);
  assert.match(r.note, /no published end date/);
});

test("verdict: unknown branch and unparseable version are UNKNOWN", () => {
  const future = verdictFor({ site: "a", php: "9.0.0" }, AS_OF);
  assert.equal(future.verdict, "UNKNOWN");
  const bad = verdictFor({ site: "a", php: "n/a" }, AS_OF);
  assert.equal(bad.verdict, "UNKNOWN");
  assert.match(bad.note, /Could not parse/);
});

test("verdict: unknown distro does not invent coverage", () => {
  const r = verdictFor(
    { site: "a", php: "8.1.34", distro: "some-host-xyz" },
    AS_OF,
  );
  assert.equal(r.verdict, "EOL");
});

test("plugin floor: CF7 blocks an 8.2 site, WooCommerce only warns as planned", () => {
  const r = verdictFor(
    { site: "a", php: "8.2.36", plugins: ["contact-form-7", "woocommerce"] },
    AS_OF,
  );
  const cf7 = r.pluginFindings.find((f) => f.plugin === "contact-form-7");
  assert.equal(cf7?.status, "blocked");
  assert.match(cf7?.note ?? "", /8\.3/);
  const woo = r.pluginFindings.find((f) => f.plugin === "woocommerce");
  assert.equal(woo, undefined);
  const r2 = verdictFor(
    { site: "a", php: "7.4.33", plugins: ["woocommerce"] },
    AS_OF,
  );
  assert.equal(r2.pluginFindings[0]?.status, "planned-block");
});

test("plugin floor: unknown plugin slug is skipped, never guessed", () => {
  const r = verdictFor(
    { site: "a", php: "7.4.33", plugins: ["some-plugin-nobody-knows"] },
    AS_OF,
  );
  assert.equal(r.pluginFindings.length, 0);
});

test("auditFleet summary counts every verdict on the mixed fixture", () => {
  const manifest = validateManifest(
    JSON.parse(
      `{"version":1,"sites":[
        {"site":"s1","php":"8.4.28"},
        {"site":"s2","php":"8.2.36"},
        {"site":"s3","php":"8.1.34"},
        {"site":"s4","php":"8.1.34","distro":"ubuntu-22.04"},
        {"site":"s5","php":"7.4.33"},
        {"site":"s6","php":"9.0.0"}]}`,
    ),
    "test",
  );
  const report = auditFleet(manifest, "test", AS_OF);
  assert.equal(report.summary.total, 6);
  assert.equal(report.summary.ok, 1);
  assert.equal(report.summary.eolSoon, 1);
  assert.equal(report.summary.eol, 2);
  assert.equal(report.summary.backportCovered, 1);
  assert.equal(report.summary.unknown, 1);
  assert.equal(report.summary.nearestEol?.site, "s2");
  assert.equal(report.summary.nearestEol?.days, 31);
});

test("auditFleet warns when the snapshot is over 90 days old", () => {
  const manifest = validateManifest(
    { version: 1, sites: [{ site: "s1", php: "8.4.28" }] },
    "test",
  );
  const report = auditFleet(manifest, "test", "2027-04-01");
  assert.equal(report.snapshotAgeDays, 122);
  assert.match(report.warnings.join(" "), /122 days old/);
});

test("validateManifest rejects bad shapes with clear errors", () => {
  assert.throws(() => validateManifest(null, "m"), /top level/);
  assert.throws(
    () => validateManifest({ version: 2, sites: [] }, "m"),
    /version/,
  );
  assert.throws(
    () => validateManifest({ version: 1, sites: [] }, "m"),
    /empty/,
  );
  assert.throws(
    () => validateManifest({ version: 1, sites: [{ site: "a" }] }, "m"),
    /needs a non-empty string "php"/,
  );
  assert.throws(
    () =>
      validateManifest(
        {
          version: 1,
          sites: [
            { site: "a", php: "8.2" },
            { site: "a", php: "8.3" },
          ],
        },
        "m",
      ),
    /duplicate site/,
  );
});

test("diff: newly EOL and lost backport are regressions; new site is not", () => {
  const base = auditFleet(
    validateManifest(
      {
        version: 1,
        sites: [
          { site: "a", php: "8.2.36" },
          { site: "b", php: "8.1.34", distro: "ubuntu-22.04" },
        ],
      },
      "test",
    ),
    "test",
    AS_OF,
  );
  const now = auditFleet(
    validateManifest(
      {
        version: 1,
        sites: [
          { site: "a", php: "8.2.36" },
          { site: "b", php: "8.1.34", distro: "ubuntu-22.04" },
          { site: "c", php: "8.4.28" },
        ],
      },
      "test",
    ),
    "test",
    "2027-05-01",
  );
  const findings = diffAgainstBaseline(base, now);
  const kinds = findings.map((f) => f.kind);
  assert.ok(kinds.includes("newly-eol")); // a: 8.2 past 2026-12-31
  assert.ok(kinds.includes("lost-backport")); // b: ubuntu 22.04 cover ended 2027-04-30
  assert.ok(kinds.includes("new-site")); // c
  assert.equal(
    isRegression(findings.find((f) => f.kind === "new-site")),
    false,
  );
  assert.equal(
    isRegression(findings.find((f) => f.kind === "newly-eol")),
    true,
  );
});

test("diff: no changes means no findings", () => {
  const m = validateManifest(
    { version: 1, sites: [{ site: "a", php: "8.4.28" }] },
    "test",
  );
  const a = auditFleet(m, "test", AS_OF);
  const b = auditFleet(m, "test", AS_OF);
  assert.equal(diffAgainstBaseline(a, b).length, 0);
});

test("explain covers every topic and rejects unknown ones", () => {
  for (const t of [
    "calendar",
    "backports",
    "wp-signal",
    "plugin-floors",
    "verdicts",
  ]) {
    const text = explainText(t);
    assert.ok(text.length > 100, t);
    assert.ok(!text.includes("\u2014"), t);
  }
  assert.match(explainText("calendar"), /2026-12-31/);
  assert.match(explainText("wp-signal"), /404/);
  assert.match(explainText("backports"), /2028-06-30/);
  assert.throws(() => explainText("nope"), /Unknown explain topic/);
});
