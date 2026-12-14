# EXOR Rust Filter / Sort Parity Report

## Scope

This report covers the typed Rust archive-query API in `rust-engine/src/query.rs`.

Supported filters:
- Inclusive raw date bounds (`date_from`, `date_to`).
- Turkish case-insensitive substring matching for league, home team, away team, and either-side team search.
- Normalized full-time and half-time score equality.
- Inclusive odds minimum / maximum bounds by market ordinal.

Supported sort fields:
- Date, league, home team, away team.
- Ascending and descending order.
- Stable tie-break by ascending match ID, preserving imported source order.

## Corrections made

1. Removed the unused legacy sort helper that caused Clippy to fail.
2. Implemented Turkish-aware natural numeric collation. Multi-digit runs compare numerically; leading-zero equivalents retain stable source order.
3. Versioned the sort collation as `EXOR_TR_V2` and the imported SQLite schema as version `5`. Schema-v4 indexes are not reused under the new collation.
4. Updated the full-archive audit to require schema version `5`.
5. Corrected benchmark date-window sampling to select chronological normalized dates rather than sorting mixed raw date formats.

## Regression coverage

The Rust test suite covers:
- Turkish dotted/dotless-I matching.
- League/team substring matching, including home/away union.
- Trigram FTS and short-query fallback.
- Full-time / half-time score normalization.
- Odds range validation and combined date/odds filtering.
- Stable ascending/descending sorting and source-order ties.
- Natural numeric sorting, including multi-digit values and leading zeros.
- Date bounds, mixed source date formats, nullable fields, and page-limit handling.

## Full-archive audit

**PASS** Full-archive import and source parity audit completed successfully.

| Measure | Verified result |
|---|---:|
| Source CSV | 253,978,735 bytes |
| Imported matches | 227,563 |
| Retained market columns | 326 |
| Normalized market columns | 256 |
| Normalized odds values | 16,800,391 |
| Populated normalized ordinals | 254 (0–255) |
| FTS5 indexed rows | 227,563 |
| Missing normalized score fields | 0 |
| Invalid normalized odds | 0 |
| Foreign-key errors | 0 |
| Sort indexes | 8 |
| Score indexes | 4 |
| Ordered source rows verified | 227,563 |
| Source market cells checked | 58,256,128 |
| Matched normalized values | 16,800,391 |
| Missing / unexpected / different values | 0 / 0 / 0 |

SQLite integrity check: `ok`.
All 20 archive metadata/invariant checks passed. Source-row parity and all 256 normalized market ordinals matched the source CSV exactly.

Import completed in 28.13 seconds. Odds normalization and full-source audit completed successfully.

## Full-archive query benchmark

Benchmark environment: GitHub Actions Ubuntu runner, release build, read-only SQLite database, 227,563 matches, database size 1,793,896,448 bytes. Each scenario used one warm-up and five measured iterations, page size 100. Times exclude HTTP and browser rendering.

| Scenario | Average | Median | P95 |
|---|---:|---:|---:|
| Date sort ascending | 0.82 ms | 0.81 ms | 0.87 ms |
| Date sort descending | 0.78 ms | 0.78 ms | 0.81 ms |
| Date window (2020-10-19 to 2024-05-15) | 23.82 ms | 23.79 ms | 24.48 ms |
| League substring | 7.01 ms | 6.99 ms | 7.11 ms |
| Team substring | 4.44 ms | 4.44 ms | 4.50 ms |
| Odds ordinal 0 range | 63.90 ms | 63.73 ms | 65.09 ms |
| Date + odds | 36.27 ms | 36.05 ms | 37.05 ms |
| League sort ascending | 0.86 ms | 0.83 ms | 0.97 ms |
| Home-team sort ascending | 0.89 ms | 0.89 ms | 0.91 ms |
| Away-team sort descending | 0.90 ms | 0.90 ms | 0.92 ms |
| Full-time score | 28.10 ms | 28.06 ms | 28.50 ms |
| Half-time score | 40.29 ms | 40.30 ms | 40.36 ms |

Final benchmark passed with a chronologically valid normalized date window: `2020-10-19 .. 2024-05-15`. The corrected selector derives date quartiles from normalized ISO dates, avoiding the mixed-format ordering error.

## CI status

On the current implementation, GitHub Actions passed:
- Rust formatting.
- Clippy with warnings denied.
- All Rust tests.
- All-target checks.
- Release builds on Linux and Windows.
- Windows PowerShell launcher syntax and combined-launcher smoke test.

## Compatibility boundary and local database note

This report validates the Rust API's typed filters and four sort keys listed above. It does not claim arbitrary-column filter/sort parity for every CSV column. Only the first 256 market ordinals are normalized and searchable by the odds filter.

A previously imported schema-v4 candidate database remains readable, but it does not contain the new `EXOR_TR_V2` sort indexes. Re-import the source CSV with the updated importer to create a schema-v5 database and activate the optimized sort indexes.

## Legacy JavaScript SQL inventory and Rust mapping review

Reviewed against `dist/js/data/sqlite.js` and the current Rust importer/API.

| Legacy JavaScript operation | Rust status after parity review |
|---|---|
| `queryArchiveSql(sql, params)` | Intentionally not exposed as arbitrary SQL over HTTP. Rust provides typed, parameterized query operations instead. Keep this low-level sql.js helper for local cache/maintenance paths. |
| `getArchiveColumns()` / `PRAGMA table_info(archive)` | Partial. Rust exposes fixed metadata fields and source market names through `market_columns`; it does not retain every arbitrary non-market CSV column. |
| `queryArchivePage()` | Partial. Rust has count + paginated match query, metadata/market filters and four sort keys. It does not yet support arbitrary projection or sorting on every source column. |
| `buildArchiveWhere()` | Extended. Rust now supports exact source metadata headers, source market headers, text-contains and numeric comparisons, score-literal equality, and the legacy missing-odds rule. Unsupported/unretained source headers are rejected instead of silently ignored. |
| `queryArchiveFilteredRows()` | Not fully equivalent. Rust does not yet provide an unbounded all-row projection of arbitrary selected source columns. |
| `queryCandidates()` | Corrected to require the exact selected source market, non-empty date and non-empty full-time score. It returns the Rust match record shape, not the legacy arbitrary selected-column projection. |
| `queryArchiveByFilters()` | Partial. Typed date/team/league/score filters exist, but the legacy 10,000-row cap and exact SQL LIKE semantics are not identical to the Rust API's page limit and normalized score behavior. |
| `compareArchiveQuery()` | Kept as a JS-side audit oracle; it is not a production archive query and should be used in parity tests rather than exposed as a Rust endpoint. |
| IndexedDB cache restore/invalidate | Intentionally remains browser-side. It is storage lifecycle code, not archive query execution. |

### Additional Rust API behavior added in this review

- `filter.<CSV header>=<value>`: filters supported source metadata headers and source market headers.
- Numeric filter values accept `>=`, `<=`, `>`, `<`, `=` followed by a decimal number.
- Score filters use normalized exact equality only for score-shaped values; other values use substring matching.
- `candidate_market=<exact source market header>`: candidate query uses that market cell, and requires date + full-time score.
- `missing_odds_only=1`: applies the same primary-market blank / value-at-or-below-one rule as the JS archive filter.
- Dynamic SQL identifiers are derived only from fixed metadata mappings or a market ordinal read from `market_columns`; values remain bound parameters.

### Explicit remaining parity gaps

1. Preserve/filter/project every non-market CSV column not represented by the 13 canonical metadata fields.
2. Arbitrary-column sorting with exact `Intl.Collator("tr-TR", { numeric: true, sensitivity: "base" })` equivalence.
3. Return arbitrary selected source columns for `queryArchivePage`, `queryArchiveFilteredRows`, and `queryCandidates`.
4. Full-archive old-JS-vs-Rust row-by-row result comparisons for representative and combined filter/sort scenarios.
5. Browser adapter integration and UI regression testing. The legacy JS layer remains in place; no UI cutover was made.

The import-integrity audit in this report verifies source ingestion and normalized odds values. It does **not** establish the five query/API parity items above.
