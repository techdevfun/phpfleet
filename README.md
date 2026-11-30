# phpfleet

Audit a WordPress fleet's PHP end-of-life exposure before 31 December 2026 - one manifest, one verdict per site, an exit code for CI.

More than half of WordPress sites will run PHP past official support on 1 January 2027 if nobody upgrades: 31% already run a version the PHP project stopped patching, and another 22.1% run PHP 8.2, whose security support ends 31 December 2026. The sites will not error. They will just stop getting patches - and plugins like Contact Form 7 (10M+ sites) already refuse to ship current versions to anything below PHP 8.3.

![phpfleet demo](demo/phpfleet-demo.gif)

## Install

Install from source only. The `phpfleet` name on npm is not published yet.

```sh
git clone https://github.com/techdevfun/phpfleet.git
cd phpfleet
npm install
npm run build
```

Then run `./dist/cli.js`, or link it locally with `npm link` for your own machine. Requires Node 20+. Zero runtime dependencies.

## Quick start

```sh
# Scaffold a manifest and config to edit
node dist/cli.js init my-fleet
cd my-fleet

# Audit the fleet (exit 1 when any site is EOL)
node dist/cli.js audit phpfleet.json

# One-line CI gate
node dist/cli.js check phpfleet.json

# Track regressions against a baseline
node dist/cli.js audit phpfleet.json --json > baseline.json
node dist/cli.js diff --baseline baseline.json phpfleet.json

# The EOL calendar, backport table, and the lagging platform signal
node dist/cli.js explain
```

## The manifest

`phpfleet.json` is the fleet you declare. One entry per site:

```json
{
  "version": 1,
  "fleet": "client sites, EU region",
  "sites": [
    { "site": "shop.example.com", "php": "8.4.28", "distro": "debian-12",
      "plugins": ["contact-form-7", "woocommerce"] },
    { "site": "blog.example.com", "php": "8.2.36", "distro": "debian-12" },
    { "site": "intranet.example.com", "php": "8.1.34", "distro": "ubuntu-22.04" },
    { "site": "archive.example.com", "php": "7.4.33" }
  ]
}
```

- `site`: a name for the site (any string, usually the domain).
- `php`: the PHP version the site runs, e.g. `8.2.36`. Distro version strings such as `8.1.2-1ubuntu2.18` parse to their major.minor branch.
- `distro` (optional): where the PHP comes from - `ubuntu-22.04`, `ubuntu-20.04-pro`, `debian-12`, `debian-11`, `rhel-8`, `rhel-9`, `sury`. This is what makes a verdict backport-aware: the same PHP 8.1 is EOL on a plain build but still covered on Ubuntu 22.04.
- `plugins` (optional): plugin slugs installed on the site. phpfleet checks them against its plugin-floor table.
- `host` and `notes` (optional): free text, shown nowhere except the JSON report.

`phpfleet.config.json` adds plugin floors of your own (for example an internal plugin that requires PHP 8.3). The shipped table stays untouched.

## Verdicts

| Verdict | Meaning |
|---|---|
| OK | Security support runs for more than 90 days. |
| EOL-SOON | Security support ends within 90 days (days left shown). |
| EOL | Past official security support, with no live backport coverage. |
| BACKPORT-COVERED | Past official support, but the declared distro/host still backports fixes until a known date (shown in the note). |
| UNKNOWN | The PHP branch is not in the calendar snapshot, or the version string could not be parsed. UNKNOWN never fails the gate. |

Exit codes: `0` = no EOL site, `1` = at least one EOL site (or a regression for `diff`), `2` = input error (bad manifest, bad date, missing file).

`audit --as-of YYYY-MM-DD` replays the audit for a past or future date, so a baseline taken on 30 November still compares cleanly on 15 January.

`audit --live-signal` (opt-in) also probes the WordPress.org version-check API once per PHP version and prints what it returns. It never changes a verdict. See "Honest limits" below for why the platform signal is not ground truth.

## The calendar (verified 2026-11-30, source: php.net)

| Branch | Active support until | Security support until |
|---|---|---|
| 8.6 | 31 Dec 2028 | 31 Dec 2030 |
| 8.5 | 31 Dec 2027 | 31 Dec 2029 |
| 8.4 | 31 Dec 2026 | 31 Dec 2028 |
| 8.3 | 31 Dec 2025 | 31 Dec 2027 |
| 8.2 | 31 Dec 2024 | **31 Dec 2026** |
| 8.1 | 25 Nov 2023 | 31 Dec 2025 |
| 8.0 | 26 Nov 2022 | 26 Nov 2023 |
| 7.4 | 28 Nov 2021 | 28 Nov 2022 |

Older branches (7.3 and below) are in `src/eol.json`. The snapshot is dated: `audit` warns when it is more than 90 days old, and `explain calendar` prints the full table with sources.

## Backports: end of official support is not the end of patching

| Distro / host | PHP | Covered until |
|---|---|---|
| Ubuntu 22.04 LTS | 8.1 | 30 Apr 2027 |
| Ubuntu 20.04 via paid Ubuntu Pro | 7.4 | 30 Apr 2030 |
| Debian 12 (bookworm) LTS | 8.2 | 30 Jun 2028 |
| Debian 11 (bullseye) LTS | 7.4 | 31 Aug 2026 (ended) |
| RHEL 8 / 9 Application Stream | 8.2 | 31 May 2029 |
| Ondrej Sury repository | 7.4 / 8.0 / 8.1 | no published end date |

Two honest consequences follow. First, a site on PHP 8.1 with `ubuntu-22.04` in the manifest is BACKPORT-COVERED, not EOL - the same version on an unknown host is EOL. Second, coverage ends: a Debian 11 site on PHP 7.4 was covered until 31 August 2026 and is EOL now. `explain backports` prints the full table with sources.

Paid extended support (CloudLinux, TuxCare, Zend) is deliberately not in the table: it depends on a live licence, and a manifest cannot prove a licence exists.

## Plugin floors

| Plugin | Minimum PHP | Since | Status |
|---|---|---|---|
| Contact Form 7 | 8.3 | 6.2 (Oct 2026) | shipped |
| WooCommerce | 8.1 | 11.6 (Feb 2027) | planned |
| Hostinger | 8.1 | 2026 | shipped |

A site below a shipped floor cannot install current versions of that plugin - security fixes included. Contact Form 7 6.2 raised its minimum from PHP 7.4 to 8.3 in October 2026; a site on PHP 8.2 stays on 6.1.7 and misses the 6.2.4 security fix (CVE-2026-114432). WooCommerce 11.6 is planned, not shipped, so it is reported as a planning warning, not a block.

## Where rivals beat us

- **Airworthy and THRG PHP Checker** (WordPress plugins, November 2026) scan your theme and plugin *code* to find what actually breaks on a newer PHP. phpfleet only checks the minimum PHP a plugin declares. It cannot tell you whether your code runs on PHP 8.3.
- **WordPress Site Health and wp-cli** read the PHP version *actually running* on the server. phpfleet trusts the manifest you write. A wrong manifest gives a wrong verdict.
- **WordPress plugins** give a site admin a one-click scan inside WordPress. phpfleet asks the operator to write a manifest file first - and gives back a whole fleet, a baseline diff, and a CI gate in return.
- **endoflife.date** is a better general EOL reference for every language. phpfleet only knows PHP, and only knows WordPress plugin floors.

What phpfleet does that none of them do: audit a whole fleet from one manifest, with backport-aware verdicts, plugin-floor checks, baseline diff, and a CI exit code - without installing anything in WordPress or SSH-ing into each site. The WP Engine PHP Compatibility Checker, the best-known tool in this space, is no longer maintained.

## Honest limits

- **phpfleet audits the manifest, not the site.** PHP version cannot be reliably read from a public site: headers are stripped, and no WordPress API field returns it. If the manifest is stale, the verdict is stale.
- **BACKPORT-COVERED is not "safe".** It means one vendor still backports fixes until a stated date. The verdict prints that date; when it passes, the site becomes EOL.
- **The WordPress.org safety signal lags reality.** The version-check API was reported to still return `is_secure: true` for PHP 8.1 on 29/11/2026, eleven months after the PHP project stopped patching it. Re-checked 30/11/2026: the servehappy endpoint returns HTTP 404, and the version-check 1.7 endpoint returns no `is_secure` field at all. The platform signal cannot be read that way any more - which is why the opt-in probe reports the raw response and never changes a verdict.
- **The 53% figure is an estimate, not a count.** About 53% of WordPress sites would run PHP past official support on 1 January 2027 if none upgraded; at the observed upgrade pace the real number is nearer 50%. phpfleet does not use that number anywhere in its verdicts.
- **The calendar snapshot is frozen at 2026-11-30.** New PHP branches and changed distro dates need a new release of this tool. The audit warns when the snapshot is over 90 days old.

## Roadmap

- SARIF output for code scanning integration.
- A GitHub Action wrapper around `check`.
- Optional `--webhook` posting of the JSON report (the caller wires Slack/email today).
- More plugin floors as vendors raise minimums.

Not planned: probing live sites to guess their PHP version, built-in email notifications, or a hosted dashboard. Those need secrets or a server; this tool is a local CLI by design.

## Why this exists

This tool answers a different question from kevgap, the factory's earlier audit CLI. kevgap measures KEV due-date exposure per asset: which CVEs are about to pass their fix deadline (vulnerability-driven, NVD/CISA data). phpfleet measures calendar end-of-life per site: which PHP versions have passed their support deadline, with backport-aware verdicts and plugin-floor checks (calendar-driven, php.net data). Different question, different data, different verdicts.

## Development

```sh
npm install
npm run build
npm test          # unit + e2e (Node 20+)
npm run test:live # live smoke: php.net, api.wordpress.org, npm registry (soft-skip on 403/429)
npm run lint
node scripts/preflight.js
```

## License

MIT. See [LICENSE](LICENSE).
