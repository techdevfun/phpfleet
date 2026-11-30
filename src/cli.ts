#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseBranch, readJsonFile, todayIso } from "./calendar.js";
import { diffAgainstBaseline, isRegression } from "./diff.js";
import { explainText } from "./explain.js";
import { loadConfig, loadManifest } from "./manifest.js";
import { fetchWpSignal } from "./probe.js";
import {
  TOOL_VERSION,
  auditFleet,
  renderCheckLine,
  renderTable,
} from "./report.js";
import type { AuditReport } from "./types.js";

const HELP = `phpfleet ${TOOL_VERSION} - fleet PHP end-of-life audit for WordPress sites

Audits the manifest YOU supply. It does not probe the live site: PHP
version cannot be reliably read from a public site, so a wrong manifest
gives a wrong verdict.

Usage:
  phpfleet init [dir]              Scaffold phpfleet.json + phpfleet.config.json
  phpfleet audit <manifest>        Verdict per site + fleet summary
  phpfleet check <manifest>        One-line CI gate (exit 0/1/2)
  phpfleet diff --baseline <file> <manifest>
                                   Fleet regression vs an earlier audit --json
  phpfleet explain [topic]         EOL calendar, backports, wp-signal,
                                   plugin-floors, verdicts (or all)

Options:
  --json             audit: print the machine-readable report
  --as-of YYYY-MM-DD audit/check/diff: pretend today is this date (reproducibility)
  --config <path>    audit/check/diff: extra plugin floors (phpfleet.config.json)
  --live-signal      audit: also probe the WordPress.org version-check API
                     (opt-in; lagging signal, never changes a verdict)

Exit codes: 0 = clean, 1 = EOL site(s) found / regression, 2 = input error.

Install from source (npm publish pending owner decision):
  git clone https://github.com/techdevfun/phpfleet.git
  cd phpfleet && npm install && npm run build
  node dist/cli.js audit phpfleet.json
`;

const SAMPLE_MANIFEST = {
  version: 1,
  fleet: "example fleet - replace with your sites",
  sites: [
    {
      site: "example-shop.test",
      php: "8.4.28",
      distro: "debian-12",
      plugins: ["contact-form-7", "woocommerce"],
      notes: "Synthetic example site.",
    },
    {
      site: "example-blog.test",
      php: "8.2.36",
      distro: "debian-12",
      plugins: ["contact-form-7"],
      notes: "Synthetic example site.",
    },
    {
      site: "example-legacy.test",
      php: "7.4.33",
      distro: "ubuntu-22.04",
      notes: "Synthetic example site.",
    },
  ],
};

const SAMPLE_CONFIG = {
  pluginFloors: {},
};

function fail(message: string): never {
  console.error(`phpfleet: ${message}`);
  process.exit(2);
}

/** Positional args, skipping the values consumed by --as-of/--config/--baseline. */
function positionalArgs(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] as string;
    if (a === "--as-of" || a === "--config" || a === "--baseline") {
      i++;
      continue;
    }
    if (a.startsWith("--")) continue;
    out.push(a);
  }
  return out;
}

function parseAsOf(args: string[]): string {
  const i = args.indexOf("--as-of");
  if (i === -1) return todayIso();
  const value = args[i + 1];
  if (
    !value ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  ) {
    fail("--as-of needs a valid date like 2026-11-30.");
  }
  return value as string;
}

function parseConfig(args: string[]) {
  const i = args.indexOf("--config");
  if (i === -1) return {};
  const path = args[i + 1];
  if (!path) fail("--config needs a path.");
  return loadConfig(path);
}

function cmdInit(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const manifestPath = join(dir, "phpfleet.json");
  const configPath = join(dir, "phpfleet.config.json");
  if (existsSync(manifestPath) || existsSync(configPath)) {
    fail(
      "phpfleet.json or phpfleet.config.json already exists - refusing to overwrite.",
    );
  }
  writeFileSync(manifestPath, `${JSON.stringify(SAMPLE_MANIFEST, null, 2)}\n`);
  writeFileSync(configPath, `${JSON.stringify(SAMPLE_CONFIG, null, 2)}\n`);
  console.log(`Created ${manifestPath}`);
  console.log(`Created ${configPath}`);
  console.log(
    "Edit phpfleet.json with your fleet, then run: phpfleet audit phpfleet.json",
  );
}

async function cmdAudit(args: string[]): Promise<number> {
  const positional = positionalArgs(args);
  if (positional.length !== 1) fail("audit needs exactly one manifest path.");
  const manifestPath = positional[0] as string;
  const asOf = parseAsOf(args);
  const config = parseConfig(args);
  const manifest = loadManifest(manifestPath);
  const report = auditFleet(manifest, manifestPath, asOf, config);
  if (args.includes("--live-signal")) {
    const branches = [
      ...new Set(
        manifest.sites
          .map((s) => parseBranch(s.php))
          .filter((b): b is string => b !== null),
      ),
    ];
    console.log("Live signal (opt-in, lagging - never changes a verdict):");
    for (const branch of branches) {
      const signal = await fetchWpSignal(`${branch}.0`);
      console.log(`  ${signal.note}`);
    }
    console.log("");
  }
  if (args.includes("--json")) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(renderTable(report));
  }
  return report.summary.eol > 0 ? 1 : 0;
}

function cmdCheck(args: string[]): number {
  const positional = positionalArgs(args);
  if (positional.length !== 1) fail("check needs exactly one manifest path.");
  const manifestPath = positional[0] as string;
  const asOf = parseAsOf(args);
  const config = parseConfig(args);
  const manifest = loadManifest(manifestPath);
  const report = auditFleet(manifest, manifestPath, asOf, config);
  console.log(renderCheckLine(report));
  return report.summary.eol > 0 ? 1 : 0;
}

function cmdDiff(args: string[]): number {
  const i = args.indexOf("--baseline");
  if (i === -1 || !args[i + 1]) fail("diff needs --baseline <file>.");
  const baselinePath = args[i + 1] as string;
  const positional = positionalArgs(args);
  if (positional.length !== 1) fail("diff needs exactly one manifest path.");
  const manifestPath = positional[0] as string;
  const asOf = parseAsOf(args);
  const config = parseConfig(args);
  const baseline = readJsonFile(baselinePath) as AuditReport;
  if (!baseline || !Array.isArray(baseline.sites)) {
    fail(
      `Baseline ${baselinePath} is not an audit report (run audit --json first).`,
    );
  }
  const manifest = loadManifest(manifestPath);
  const current = auditFleet(manifest, manifestPath, asOf, config);
  const findings = diffAgainstBaseline(baseline, current);
  const regressions = findings.filter(isRegression);
  if (findings.length === 0) {
    console.log("phpfleet diff: no changes vs baseline.");
    return 0;
  }
  for (const f of findings) {
    const mark = isRegression(f) ? "REGRESSION" : "note";
    console.log(`[${mark}] ${f.site}: ${f.detail}`);
  }
  console.log(
    `phpfleet diff: ${findings.length} change(s), ${regressions.length} regression(s) vs baseline.`,
  );
  return regressions.length > 0 ? 1 : 0;
}

function cmdExplain(args: string[]): number {
  const topic = args.find((a) => !a.startsWith("--"));
  console.log(explainText(topic));
  return 0;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    console.log(HELP);
    process.exit(args.length === 0 ? 2 : 0);
  }
  if (args.includes("--version") || args.includes("-v")) {
    console.log(`phpfleet ${TOOL_VERSION}`);
    process.exit(0);
  }
  const [cmd, ...rest] = args;
  let code = 0;
  if (cmd === "init") {
    if (rest.length > 1) fail("init takes at most one directory.");
    cmdInit(rest[0] ?? ".");
  } else if (cmd === "audit") {
    code = await cmdAudit(rest);
  } else if (cmd === "check") {
    code = cmdCheck(rest);
  } else if (cmd === "diff") {
    code = cmdDiff(rest);
  } else if (cmd === "explain") {
    code = cmdExplain(rest);
  } else {
    fail(`Unknown command "${cmd}". Run phpfleet --help.`);
  }
  process.exit(code);
}

main().catch((e: Error) => {
  console.error(`phpfleet: ${e.message}`);
  process.exit(2);
});
