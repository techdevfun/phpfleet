import { readFileSync } from "node:fs";
import eolData from "./eol.json" with { type: "json" };
import backportData from "./backports.json" with { type: "json" };
import pluginData from "./plugins.json" with { type: "json" };
import type {
  BackportEntry,
  EolBranch,
  PluginFloor,
  PluginFinding,
  SiteEntry,
  SiteResult,
} from "./types.js";

export const SNAPSHOT_VERIFIED = (eolData as { verified: string }).verified;
export const EOL_SOON_DAYS = 90;

export function loadCalendar(): EolBranch[] {
  return (eolData as { branches: EolBranch[] }).branches;
}

export function loadBackports(): BackportEntry[] {
  return (backportData as { entries: BackportEntry[] }).entries;
}

export function loadPluginFloors(): PluginFloor[] {
  return (pluginData as { plugins: PluginFloor[] }).plugins;
}

/** Parse "8.1.2-1ubuntu2.18", "PHP 8.1.2", "8.2" into "8.1" / "8.2". */
export function parseBranch(raw: string): string | null {
  const m = raw.match(/(\d+)\.(\d+)/);
  if (!m) return null;
  return `${m[1]}.${m[2]}`;
}

/** Compare two "major.minor" branches: -1, 0, 1. */
export function compareBranches(a: string, b: string): number {
  const [aMaj, aMin] = a.split(".").map(Number);
  const [bMaj, bMin] = b.split(".").map(Number);
  if (aMaj !== bMaj) return aMaj < bMaj ? -1 : 1;
  if (aMin !== bMin) return aMin < bMin ? -1 : 1;
  return 0;
}

/** Whole days from date a (YYYY-MM-DD) to date b (YYYY-MM-DD), UTC. */
export function daysBetween(a: string, b: string): number {
  const ms = Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function findBackport(
  distro: string | undefined,
  branch: string,
): BackportEntry | undefined {
  if (!distro) return undefined;
  const key = distro.trim().toLowerCase();
  return loadBackports().find(
    (e) => e.distro.toLowerCase() === key && e.branch === branch,
  );
}

export function checkPluginFloors(
  site: SiteEntry,
  branch: string | null,
): PluginFinding[] {
  const findings: PluginFinding[] = [];
  if (!branch || !site.plugins) return findings;
  for (const slug of site.plugins) {
    const floor = loadPluginFloors().find((p) => p.slug === slug);
    if (!floor) continue; // unknown plugin: never guess a floor
    if (compareBranches(branch, floor.minPhp) >= 0) continue;
    findings.push({
      plugin: floor.slug,
      name: floor.name,
      requiredPhp: floor.minPhp,
      status: floor.status === "shipped" ? "blocked" : "planned-block",
      note:
        floor.status === "shipped"
          ? `${floor.name} ${floor.since} needs PHP ${floor.minPhp} - this site cannot install current versions, security fixes included.`
          : `${floor.name} ${floor.since} will need PHP ${floor.minPhp} - plan the upgrade before the floor ships.`,
    });
  }
  return findings;
}

export function verdictFor(site: SiteEntry, asOf: string): SiteResult {
  const base: SiteResult = {
    site: site.site,
    php: site.php,
    branch: null,
    verdict: "UNKNOWN",
    daysToEol: null,
    eolDate: null,
    coverageUntil: null,
    coverageSource: null,
    distro: site.distro ?? null,
    note: "",
    pluginFindings: [],
  };
  const branch = parseBranch(site.php);
  if (!branch) {
    base.note = `Could not parse a PHP version from "${site.php}" - check the manifest entry.`;
    return base;
  }
  base.branch = branch;
  const cal = loadCalendar().find((b) => b.branch === branch);
  if (!cal) {
    base.note = `PHP ${branch} is not in the EOL calendar snapshot (verified ${SNAPSHOT_VERIFIED}) - it may be newer than this release of phpfleet.`;
    base.pluginFindings = checkPluginFloors(site, branch);
    return base;
  }
  base.eolDate = cal.securityUntil;
  base.daysToEol = daysBetween(asOf, cal.securityUntil);
  base.pluginFindings = checkPluginFloors(site, branch);

  if (base.daysToEol > EOL_SOON_DAYS) {
    base.verdict = "OK";
    base.note =
      asOf > cal.activeUntil
        ? `Security fixes only since ${cal.activeUntil}; supported until ${cal.securityUntil}.`
        : `Actively supported until ${cal.activeUntil}; security fixes until ${cal.securityUntil}.`;
    return base;
  }
  if (base.daysToEol >= 0) {
    base.verdict = "EOL-SOON";
    base.note =
      base.daysToEol === 0
        ? `Security support ends today (${cal.securityUntil}).`
        : `Security support ends in ${base.daysToEol} day${base.daysToEol === 1 ? "" : "s"} (${cal.securityUntil}).`;
    return base;
  }
  // Past official security support: a distro/host backport may still cover it.
  const past = -base.daysToEol;
  const entry = findBackport(site.distro, branch);
  if (!entry) {
    base.verdict = "EOL";
    base.note = `End of life ${past} day${past === 1 ? "" : "s"} ago (${cal.securityUntil}); no backport coverage declared for this site.`;
    return base;
  }
  base.coverageUntil = entry.coverageUntil;
  base.coverageSource = entry.source;
  if (entry.coverageUntil === null) {
    base.verdict = "BACKPORT-COVERED";
    base.note = `Past official support (${cal.securityUntil}), but ${entry.source} still backports fixes with no published end date - confirm with the vendor.`;
    return base;
  }
  if (daysBetween(asOf, entry.coverageUntil) >= 0) {
    base.verdict = "BACKPORT-COVERED";
    const paid = entry.paid ? " (paid licence)" : "";
    base.note = `Past official support (${cal.securityUntil}), but ${entry.source} covers PHP ${branch} until ${entry.coverageUntil}${paid}.`;
    return base;
  }
  base.verdict = "EOL";
  base.note = `End of life ${past} day${past === 1 ? "" : "s"} ago (${cal.securityUntil}); backport coverage from ${entry.source} ended ${entry.coverageUntil}.`;
  return base;
}

/** Read a JSON file, throwing a plain Error with a readable message. */
export function readJsonFile(path: string): unknown {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    throw new Error(`Cannot read ${path}: ${(e as Error).message}`, {
      cause: e,
    });
  }
  try {
    return JSON.parse(text) as unknown;
  } catch (e) {
    throw new Error(`Invalid JSON in ${path}: ${(e as Error).message}`, {
      cause: e,
    });
  }
}
