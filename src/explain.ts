import {
  loadBackports,
  loadCalendar,
  loadPluginFloors,
  SNAPSHOT_VERIFIED,
} from "./calendar.js";

const CALENDAR_INTRO = [
  "PHP EOL calendar (php.net, verified 2026-11-30)",
  "Each PHP branch gets two years of active support, then two years of",
  "security fixes only. After that the PHP project stops fixing it.",
  "",
];

const BACKPORTS_INTRO = [
  "Backports: who still patches old PHP (verified 2026-11-30)",
  "Once the PHP project stops fixing a version, fixes can still come from",
  "the Linux distribution or host, on their own timetable. phpfleet counts",
  "a site as BACKPORT-COVERED only when the distro/host in the manifest",
  "matches a row below and its coverage end date is still in the future.",
  "Paid extended support (CloudLinux, TuxCare, Zend) is not in the table:",
  "it depends on a live licence, so a manifest cannot prove it.",
  "",
];

const WP_SIGNAL = [
  "The WordPress.org safety signal lags reality",
  "WordPress.org publishes PHP usage statistics, but its own safety signal",
  "does not track the PHP project's support dates. The trend that started",
  "this tool reported that the version-check API still returned",
  "is_secure: true for PHP 8.1 on 29/11/2026, eleven months after the PHP",
  "project stopped patching it. Re-checked 30/11/2026: the servehappy",
  "endpoint returns HTTP 404, and the version-check 1.7 endpoint returns",
  "200 with an offers list and no is_secure field at all. The platform",
  "signal cannot be read that way any more. phpfleet's opt-in probe",
  "(audit --live-signal) reports exactly what the API returns and never",
  "lets it change a verdict. Do not trust a 'secure' label from the",
  "platform when the calendar says otherwise.",
  "",
];

const PLUGIN_FLOORS = [
  "Plugin floors: when plugins stop shipping fixes for old PHP",
  "A plugin that raises its minimum PHP stops shipping updates - security",
  "fixes included - to sites below that floor. The floor is what the",
  "plugin declares in its readme, not a code scan: phpfleet cannot tell",
  "you whether your theme code runs on PHP 8.3, only that the plugin",
  "will no longer update on your version.",
  "",
];

const VERDICTS = [
  "Verdicts",
  "OK - security support runs for more than 90 days.",
  "EOL-SOON - security support ends within 90 days (days left shown).",
  "EOL - past official security support, with no live backport coverage.",
  "BACKPORT-COVERED - past official support, but the declared distro/host",
  "  still backports fixes until a known date (shown in the note).",
  "UNKNOWN - the PHP branch is not in the calendar snapshot, or the",
  "  version string could not be parsed. UNKNOWN never fails the gate.",
  "",
  "phpfleet audits the manifest you supply. It does not probe the live",
  "site: PHP version cannot be reliably read from a public site (headers",
  "are stripped, and no WordPress API field returns it). A wrong manifest",
  "gives a wrong verdict.",
  "",
];

function calendarTable(): string[] {
  const lines = [...CALENDAR_INTRO];
  lines.push("BRANCH  ACTIVE UNTIL  SECURITY UNTIL");
  for (const b of loadCalendar()) {
    lines.push(
      `${b.branch.padEnd(8)}${b.activeUntil.padEnd(14)}${b.securityUntil}`,
    );
  }
  lines.push("");
  lines.push("Sources: https://www.php.net/supported-versions.php");
  lines.push("         https://www.php.net/eol.php");
  return lines;
}

function backportTable(): string[] {
  const lines = [...BACKPORTS_INTRO];
  lines.push("DISTRO / BRANCH  COVERS UNTIL  SOURCE");
  for (const e of loadBackports()) {
    const until = e.coverageUntil ?? "no published end date";
    const paid = e.paid ? " (paid)" : "";
    lines.push(`${e.distro} / ${e.branch}  ${until}  ${e.source}${paid}`);
  }
  return lines;
}

function pluginTable(): string[] {
  const lines = [...PLUGIN_FLOORS];
  lines.push("PLUGIN           MIN PHP  SINCE            STATUS");
  for (const p of loadPluginFloors()) {
    lines.push(
      `${p.slug.padEnd(17)}${p.minPhp.padEnd(9)}${p.since.padEnd(17)}${p.status}`,
    );
  }
  lines.push("");
  lines.push(
    "Sources: contactform7.com; adamgreenough.net; WordPress.org plugin directory.",
  );
  return lines;
}

export function explainText(topic: string | undefined): string {
  const t = (topic ?? "all").toLowerCase();
  const sections: Record<string, () => string[]> = {
    calendar: calendarTable,
    backports: backportTable,
    "wp-signal": () => WP_SIGNAL,
    "plugin-floors": pluginTable,
    verdicts: () => VERDICTS,
  };
  if (t === "all") {
    return [
      ...calendarTable(),
      "",
      ...backportTable(),
      "",
      ...WP_SIGNAL,
      ...pluginTable(),
      "",
      ...VERDICTS,
    ].join("\n");
  }
  const fn = sections[t];
  if (!fn) {
    const known = Object.keys(sections).join(", ");
    throw new Error(
      `Unknown explain topic "${topic}". Known topics: ${known}.`,
    );
  }
  return fn().join("\n");
}

export { SNAPSHOT_VERIFIED };
