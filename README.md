# Baseline Compatibility Checker

[![CI](https://github.com/your-org-or-user/baseline-compat-checker/actions/workflows/ci.yml/badge.svg)](./.github/workflows/ci.yml)

Highlights CSS / HTML / JS (web platform) features in your workspace that are not yet in the Web Platform Baseline or are in a future Baseline year relative to your configured threshold.

## What It Does
| Language | Coverage |
|----------|----------|
| CSS / SCSS / Less | Properties & at‑rules (with suppression comments & Quick Fixes) |
| HTML | Elements & attributes |
| JavaScript / TypeScript (incl. React variants) | Web API identifiers (heuristic) |

Diagnostics include:
* Baseline status (in baseline, future year X, or missing) – based on the `web-features` dataset.
* Hover: feature title, baseline status/year, kind, dataset version, MDN link, description & syntax (if supplied).
* Code Actions: View MDN, Copy MDN URL, Suppress (line / next-line / block), Add to ignore list, Adjust Baseline Year.

## Suppression Tokens
| Comment | Effect |
|---------|--------|
| `/* baseline-ignore */` | Suppresses the first diagnostic in the following block scope (first occurrence). |
| `/* baseline-ignore-next-line */` | Suppresses diagnostics only on the next line. |
| `/* baseline-ignore-line */` | Suppresses diagnostics on the same line. |

## Settings
| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `baselineChecker.enable` | boolean | true | Master enable/disable toggle. |
| `baselineChecker.minYear` | number | 2024 | Minimum acceptable Baseline year; higher years flag more features. |
| `baselineChecker.ignoreList` | string[] | [] | List of feature IDs (lowercase) to suppress globally. |
| `baselineChecker.severity` | string | warning | Diagnostic severity (error, warning, information, hint). |
| `baselineChecker.autoUpdateDataset` | boolean | true | Periodically refresh the dataset (once per day). |

## Quick Fix Commands
Triggered via the standard VS Code Quick Fix (Ctrl+.):
* Baseline: View MDN
* Baseline: Copy MDN URL
* Baseline: Suppress (inserts correct suppression comment)
* Baseline: Add to Ignore List
* Baseline: Adjust Baseline Year (sets `baselineChecker.minYear` to the feature’s baseline year)

## Status Bar
Displays current dataset version or fallback/error state. Click to refresh.

## Performance
An LRU cache reduces repeated feature lookups. You can run the synthetic benchmark:
```
npm run benchmark
```

## Development
1. Clone & install: `npm install`
2. Compile: `npm run compile` (or `npm run watch`)
3. Launch Extension Host: F5 ("Run Extension" launch config)
4. Run tests: `npm test` (Mocha – 19+ tests covering diagnostics, actions, hover, cache, disable behavior)
5. Lint: `npm run lint`

### Folder Overview
| Path | Purpose |
|------|---------|
| `src/dataset.ts` | Loads & normalizes `web-features`; caching & normalization heuristics. |
| `src/parsers/` | Language-specific scanners generating diagnostics. |
| `src/hover.ts` | Hover provider with description & syntax extraction. |
| `src/codeActions.ts` | Quick Fix implementations. |
| `test/` | Mocha test suite (runs on compiled output). |
| `src/scripts/benchmark.ts` | Synthetic performance benchmark. |

### Disable Behavior
Setting `baselineChecker.enable` to `false` now:
* Cancels all pending scans & scheduled auto-update timers
* Clears every diagnostic immediately
* Freezes dataset auto-update (no background fetches)
Re-enabling performs an immediate full rescan and re-schedules the daily dataset freshness check.

## Roadmap / Open Tasks
* Multi-language message cohesion
* Baseline year suggestion engine
* Polyfill suggestions (optional)
* Telemetry (opt‑in)
* Expanded docs examples

## Contributing
PRs welcome. Please run:
```
npm run lint
npm test
```
before submitting.

## License
MIT
