export type Verdict =
  "OK" | "EOL-SOON" | "EOL" | "BACKPORT-COVERED" | "UNKNOWN";

export interface SiteEntry {
  site: string;
  php: string;
  distro?: string;
  host?: string;
  plugins?: string[];
  notes?: string;
}

export interface Manifest {
  version: 1;
  fleet?: string;
  sites: SiteEntry[];
}

export interface PluginFloor {
  slug: string;
  name: string;
  minPhp: string;
  since: string;
  status: "shipped" | "planned";
  source: string;
}

export interface PluginFinding {
  plugin: string;
  name: string;
  requiredPhp: string;
  status: "blocked" | "planned-block";
  note: string;
}

export interface BackportEntry {
  distro: string;
  branch: string;
  coverageUntil: string | null;
  paid: boolean;
  source: string;
  note?: string;
}

export interface EolBranch {
  branch: string;
  released: string;
  activeUntil: string;
  securityUntil: string;
}

export interface SiteResult {
  site: string;
  php: string;
  branch: string | null;
  verdict: Verdict;
  daysToEol: number | null;
  eolDate: string | null;
  coverageUntil: string | null;
  coverageSource: string | null;
  distro: string | null;
  note: string;
  pluginFindings: PluginFinding[];
}

export interface FleetSummary {
  total: number;
  ok: number;
  eolSoon: number;
  eol: number;
  backportCovered: number;
  unknown: number;
  pluginBlocked: number;
  nearestEol: { site: string; days: number } | null;
}

export interface AuditReport {
  tool: string;
  version: string;
  asOf: string;
  snapshotVerified: string;
  snapshotAgeDays: number;
  manifest: string;
  warnings: string[];
  sites: SiteResult[];
  summary: FleetSummary;
}
