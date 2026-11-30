# Contributing to phpfleet

## Bug reports

Open an issue with:

- the phpfleet version (`phpfleet --version` prints it),
- the command and its full output,
- the manifest (with site names changed if they are private - phpfleet
  only reads the manifest file you point it at; it never contacts a site).

## Development

```sh
npm install
npm run build
npm test          # unit + e2e
npm run test:live # live smoke (needs network; soft-skips offline)
npm run lint      # eslint + prettier
node scripts/preflight.js
```

## Rules for contributors

- Zero runtime dependencies. Keep it that way.
- The tool only reads text: it never runs code from an artifact. The
  only exception is `audit --recheck`, which calls `lean` / `lake` on
  files the user points it at, and only when that toolchain is present.
- Never print, log, or store a credential, token, or password. phpfleet
  has no use for any of them.
- Public content is 100% ASCII English. No em dash - use a hyphen.
- A new rule needs a unit test, a fixture, and a line in the README
  only if it changes behavior users can see.
- Never write that a theorem "is true" or "is proven". phpfleet
  reports gaps found by its static rules, not a verdict on whether a
  theorem is true. A VERIFIED verdict means no gaps were found by the
  7 static rules - a human still has to read the statement.
- Never invent a fixture for a real proof artifact. Fixtures are
  synthetic or clearly labelled RECONSTRUCTED from public reporting.
- Never state a math claim as proven or unproven. The tool audits the
  artifact it is given, nothing else.
