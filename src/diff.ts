import type { AuditReport } from "./types.js";

export interface DiffFinding {
  site: string;
  kind:
    | "newly-eol"
    | "lost-backport"
    | "newly-eol-soon"
    | "new-plugin-block"
    | "new-site"
    | "removed-site";
  detail: string;
}

/** Compare a fresh audit against a baseline (an earlier audit --json). */
export function diffAgainstBaseline(
  baseline: AuditReport,
  current: AuditReport,
): DiffFinding[] {
  const findings: DiffFinding[] = [];
  const baseBySite = new Map(baseline.sites.map((s) => [s.site, s]));
  const seen = new Set<string>();
  for (const s of current.sites) {
    seen.add(s.site);
    const b = baseBySite.get(s.site);
    if (!b) {
      findings.push({
        site: s.site,
        kind: "new-site",
        detail: `New site in the fleet (${s.php}, ${s.verdict}).`,
      });
      continue;
    }
    if (s.verdict === "EOL" && b.verdict !== "EOL") {
      findings.push({
        site: s.site,
        kind: "newly-eol",
        detail: `Was ${b.verdict}, now EOL (PHP ${s.php}, support ended ${s.eolDate}).`,
      });
    }
    if (s.verdict === "EOL" && b.verdict === "BACKPORT-COVERED") {
      findings.push({
        site: s.site,
        kind: "lost-backport",
        detail: `Backport coverage ended (was covered until ${b.coverageUntil}); now EOL.`,
      });
    }
    if (s.verdict === "EOL-SOON" && b.verdict === "OK") {
      findings.push({
        site: s.site,
        kind: "newly-eol-soon",
        detail: `Entered the 90-day window (PHP ${s.php}, ${s.daysToEol} days left).`,
      });
    }
    const baseBlocked = new Set(
      b.pluginFindings
        .filter((f) => f.status === "blocked")
        .map((f) => f.plugin),
    );
    for (const f of s.pluginFindings) {
      if (f.status === "blocked" && !baseBlocked.has(f.plugin)) {
        findings.push({
          site: s.site,
          kind: "new-plugin-block",
          detail: f.note,
        });
      }
    }
  }
  for (const b of baseline.sites) {
    if (!seen.has(b.site)) {
      findings.push({
        site: b.site,
        kind: "removed-site",
        detail: `Site left the fleet (was ${b.php}, ${b.verdict}).`,
      });
    }
  }
  return findings;
}

/** A regression is a finding the operator must act on. */
export function isRegression(f: DiffFinding): boolean {
  return (
    f.kind === "newly-eol" ||
    f.kind === "lost-backport" ||
    f.kind === "new-plugin-block"
  );
}
