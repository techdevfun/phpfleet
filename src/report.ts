import {
  SNAPSHOT_VERIFIED,
  compareBranches,
  daysBetween,
  loadPluginFloors,
  verdictFor,
} from "./calendar.js";
import type {
  AuditReport,
  FleetSummary,
  Manifest,
  PluginFloor,
  SiteResult,
} from "./types.js";
import type { FleetConfig } from "./manifest.js";

export const TOOL_VERSION = "0.1.0";

function mergedFloors(config: FleetConfig): PluginFloor[] {
  const shipped = loadPluginFloors();
  const extra = config.pluginFloors ?? {};
  const out = shipped.filter((p) => !(p.slug in extra));
  for (const floor of Object.values(extra)) out.push(floor);
  return out;
}

/** Re-check plugin floors using the merged (shipped + config) table. */
function floorsFor(
  site: { site: string; php: string; plugins?: string[] },
  branch: string | null,
  floors: PluginFloor[],
) {
  if (!branch || !site.plugins) return [];
  const found = [];
  for (const slug of site.plugins) {
    const floor = floors.find((p) => p.slug === slug);
    if (!floor) continue;
    if (compareBranches(branch, floor.minPhp) >= 0) continue;
    found.push({
      plugin: floor.slug,
      name: floor.name,
      requiredPhp: floor.minPhp,
      status: floor.status === "shipped" ? "blocked" : "planned-block",
      note:
        floor.status === "shipped"
          ? `${floor.name} ${floor.since} needs PHP ${floor.minPhp} - this site cannot install current versions, security fixes included.`
          : `${floor.name} ${floor.since} will need PHP ${floor.minPhp} - plan the upgrade before the floor ships.`,
    } as const);
  }
  return found;
}

export function auditFleet(
  manifest: Manifest,
  manifestPath: string,
  asOf: string,
  config: FleetConfig = {},
): AuditReport {
  const floors = mergedFloors(config);
  const sites: SiteResult[] = manifest.sites.map((site) => {
    const result = verdictFor(site, asOf);
    // verdictFor uses the shipped plugin table; re-check with the merged
    // table so config overrides apply.
    result.pluginFindings = floorsFor(site, result.branch, floors);
    return result;
  });
  const summary: FleetSummary = {
    total: sites.length,
    ok: 0,
    eolSoon: 0,
    eol: 0,
    backportCovered: 0,
    unknown: 0,
    pluginBlocked: 0,
    nearestEol: null,
  };
  for (const s of sites) {
    if (s.verdict === "OK") summary.ok++;
    else if (s.verdict === "EOL-SOON") summary.eolSoon++;
    else if (s.verdict === "EOL") summary.eol++;
    else if (s.verdict === "BACKPORT-COVERED") summary.backportCovered++;
    else summary.unknown++;
    if (s.pluginFindings.some((f) => f.status === "blocked")) {
      summary.pluginBlocked++;
    }
    if (
      s.daysToEol !== null &&
      s.daysToEol >= 0 &&
      (summary.nearestEol === null || s.daysToEol < summary.nearestEol.days)
    ) {
      summary.nearestEol = { site: s.site, days: s.daysToEol };
    }
  }
  const snapshotAgeDays = daysBetween(SNAPSHOT_VERIFIED, asOf);
  const warnings: string[] = [];
  if (snapshotAgeDays > 90) {
    warnings.push(
      `EOL calendar snapshot is ${snapshotAgeDays} days old (verified ${SNAPSHOT_VERIFIED}) - re-verify the dates before trusting verdicts.`,
    );
  }
  if (summary.unknown > 0) {
    warnings.push(
      `${summary.unknown} site(s) have an UNKNOWN verdict - their PHP branch is not in the calendar snapshot.`,
    );
  }
  return {
    tool: "phpfleet",
    version: TOOL_VERSION,
    asOf,
    snapshotVerified: SNAPSHOT_VERIFIED,
    snapshotAgeDays,
    manifest: manifestPath,
    warnings,
    sites,
    summary,
  };
}

function pad(s: string, n: number): string {
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

export function renderTable(report: AuditReport): string {
  const lines: string[] = [];
  lines.push(
    `phpfleet audit - ${report.summary.total} site(s) as of ${report.asOf} (calendar verified ${report.snapshotVerified})`,
  );
  lines.push(
    "Audits the manifest you supplied - it does not probe the live site.",
  );
  lines.push("");
  lines.push(
    `${pad("SITE", 28)} ${pad("PHP", 10)} ${pad("VERDICT", 16)} ${pad("DAYS", 10)} NOTE`,
  );
  lines.push("-".repeat(100));
  for (const s of report.sites) {
    const days =
      s.daysToEol === null
        ? "-"
        : s.daysToEol >= 0
          ? String(s.daysToEol)
          : `${-s.daysToEol} past`;
    lines.push(
      `${pad(s.site, 28)} ${pad(s.php, 10)} ${pad(s.verdict, 16)} ${pad(days, 10)} ${s.note}`,
    );
    for (const f of s.pluginFindings) {
      lines.push(
        `${pad("", 28)} ${pad("", 10)} ${pad("PLUGIN", 16)} ${pad("", 10)} ${f.note}`,
      );
    }
  }
  lines.push("-".repeat(100));
  const sum = report.summary;
  lines.push(
    `Summary: ${sum.ok} OK, ${sum.eolSoon} EOL-SOON, ${sum.eol} EOL, ${sum.backportCovered} BACKPORT-COVERED, ${sum.unknown} UNKNOWN; ${sum.pluginBlocked} site(s) blocked from plugin updates.`,
  );
  if (sum.nearestEol) {
    lines.push(
      `Nearest deadline: ${sum.nearestEol.site} in ${sum.nearestEol.days} day(s).`,
    );
  }
  for (const w of report.warnings) lines.push(`WARNING: ${w}`);
  return lines.join("\n");
}

export function renderCheckLine(report: AuditReport): string {
  const sum = report.summary;
  const status = sum.eol > 0 ? "FAIL" : "OK";
  return (
    `phpfleet check: ${sum.total} site(s), ${sum.eol} EOL, ` +
    `${sum.eolSoon} EOL-SOON, ${sum.backportCovered} BACKPORT-COVERED, ` +
    `${sum.unknown} UNKNOWN - ${status}`
  );
}
