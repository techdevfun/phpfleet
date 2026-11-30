# Examples

Synthetic fleet manifests for trying phpfleet. Every fixture is synthetic -
none of these is a real fleet, and no site name here is a real site. Verdicts
below assume `--as-of 2026-11-30` (the date the calendar snapshot was
verified).

| Fixture | Expected result |
| --- | --- |
| fleet-mixed | 1 OK, 2 EOL-SOON, 2 EOL, 1 BACKPORT-COVERED; exit 1 |
| fleet-plugin-blocked | forms.example.test blocked from Contact Form 7 updates (needs PHP 8.3) |
| fleet-unknown | 2 UNKNOWN; exit 0 (UNKNOWN never fails the gate) |

Run one with:

```sh
node dist/cli.js audit examples/fleet-mixed/manifest.json --as-of 2026-11-30
node dist/cli.js audit examples/fleet-plugin-blocked/manifest.json --as-of 2026-11-30
node dist/cli.js audit examples/fleet-unknown/manifest.json --as-of 2026-11-30
```
