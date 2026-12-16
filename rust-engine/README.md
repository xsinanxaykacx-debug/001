# EXOR Rust Engine

An isolated Rust engine for importing the EXOR football archive into SQLite, normalizing market odds, and querying matches. An opt-in Rust query panel is available in the browser application; the legacy archive view and analysis pipeline remain the default.

## Capabilities

- Streaming CSV parser with UTF-8 validation, quoted commas, escaped quotes, CRLF, and multiline fields.
- Football-row classification and market-header filtering, including Turkish casing and UTF-8 BOM handling.
- Batched SQLite import with a separate temporary database, transactional batches, indexes, and no-overwrite publication.
- Versioned SQLite schema with one-based source CSV record ordinals and import metadata (source fingerprint, byte size, record count, imported match count, and timestamp). The fingerprint uses FNV-1a 64-bit for source-change detection; it is not a cryptographic integrity guarantee.
- Odds normalization from wide `match_odds` columns into indexed `odds_values`.
- Parameterized match queries with date, league, home/away team, and odds-range filters.
- Stable sorting by date, league, home team, or away team; bounded pagination.
- A normalized-date expression index so date filtering and sorting can use the same indexed expression as the query API.
- Dedicated away-team indexing; the combined home/away index also supports home-team filters.
- Cross-platform CI checks on Windows and Ubuntu, plus the existing JavaScript regression suite. A dedicated full-archive job verifies the Git LFS source, imports and normalizes the complete archive, compares every imported match in source order (all metadata fields and all 326 raw market columns) against the CSV, then checks every searchable source odds cell against normalized SQLite values.

## Build, format, lint, and test

Run from the repository root:

```powershell
cargo fmt --manifest-path rust-engine/Cargo.toml --all -- --check
cargo clippy --manifest-path rust-engine/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path rust-engine/Cargo.toml --all-targets --locked
cargo check --manifest-path rust-engine/Cargo.toml --all-targets --locked
cargo build --manifest-path rust-engine/Cargo.toml --bins --release --locked
```

GitHub Actions runs these checks on `windows-latest` and `ubuntu-latest`, and runs the existing Node.js suite on Ubuntu. The Rust CI executes all 78 Rust tests and builds the optimized binaries on Windows and Ubuntu; the legacy JavaScript suite executes 177 tests. A shared CSV parity fixture is consumed by both Rust importer and JavaScript loader tests. The latest full-archive CI run passed: all 227,563 imported matches matched the source CSV in order across 13 metadata fields and 326 raw market columns; all 58,256,128 searchable odds cells were checked, with 16,800,391 exact numeric matches and zero missing, unexpected, or different values. The full-archive job is opt-in: trigger it with a push commit message containing `[full-archive]`.

## Start EXOR and the Rust API together

From the repository root in PowerShell:

```powershell
.\start-exor.ps1
```

The launcher uses only the prepared `data.csv` in the repository root (preferred) or `dist` folder. It records a SHA-256 fingerprint beside the candidate DB; if the marker is missing (including databases created by older launchers) or `data.csv` changes, it backs up the old DB and rebuilds it from `data.csv`. It then normalizes market odds, starts the Rust API and the existing Python proxy, verifies both HTTP endpoints, and opens `oran.html`. Use `.\start-exor.ps1 -RebuildDatabase` to force a backup and rebuild. The original `data.csv` is read-only input and is never modified.

The source CSV is never modified. Import creates a separate candidate SQLite database; the Rust API opens that candidate database read-only. This is a PowerShell launcher, not a single-file EXE package.

## Full archive query benchmark

The opt-in GitHub Actions benchmark is executed against the complete 227,563-match database (326 market columns, 16,800,391 normalized odds; final SQLite file 1,659,133,952 bytes). Results below are the mean wall time of five measured runs after one warm-up, with a 100-row page, on a GitHub-hosted Ubuntu runner:

| Scenario | Mean |
|---|---:|
| Date sort, ascending | 0.89 ms |
| Date sort, descending | 0.91 ms |
| Date range | 0.73 ms |
| League substring | 92.15 ms |
| Team substring | 112.51 ms |
| Odds ordinal 0 range | 52.90 ms |
| Date range + odds | 6.56 ms |
| Full-time score | 37.64 ms |
| Half-time score | 37.49 ms |

These are warm-cache SQLite query measurements. They exclude HTTP serialization, socket transfer, and browser rendering; they are not a JavaScript-vs-Rust comparison or a cold-start benchmark.

## Import a CSV archive

From the repository root:

```powershell
cargo run --release --manifest-path rust-engine/Cargo.toml --bin exor-import
```

Defaults:
- Source: `data.csv` (repository root; `dist/data.csv` is the fallback)
- Destination: `dist/exor-rust-import-candidate.db`
- Batch size: 500 matches

Optional arguments override the source and destination:

```powershell
cargo run --release --manifest-path rust-engine/Cargo.toml --bin exor-import -- .\dist\data.csv .\dist\exor-rust-import-candidate.db
```

The importer never defaults to `dist/exor.db`, refuses to overwrite an existing destination, and publishes a completed temporary database only after a successful import. The original CSV is not modified. Each imported match stores its one-based logical CSV record ordinal in `matches.source_row_ordinal`. The `engine_metadata` table records `schema_version`, `source_filename`, `source_fingerprint_algorithm`, `source_fingerprint`, `source_size_bytes`, `source_record_count`, `imported_match_count`, and `imported_at_unix_seconds`.

## Normalize odds

Pass an existing candidate database explicitly:

```powershell
cargo run --release --manifest-path rust-engine/Cargo.toml --bin exor-normalize -- .\dist\exor-rust-import-candidate.db
```

Normalization:
- Preserves the original wide `match_odds` table.
- Converts the first 256 market columns (ordinals 0–255), matching the current query API limit.
- Accepts decimal points and decimal commas.
- Ignores blank, dash, malformed, non-finite, and non-positive values.
- Creates `odds_values` and two odds-query indexes in one transaction. The importer also creates `idx_matches_date_key`, an expression index matching the query API's normalized date expression.
- Refuses to replace an existing `odds_values` table.
- Runs SQLite `integrity_check` after normalization.

The imported archive currently has 326 retained market columns; 70 columns beyond the query API's 256-column limit remain available in the original wide table but are not currently searchable through `OddsFilter`.

## Query API

The imported SQLite schema is version 3. It stores normalized full-time and half-time scores with date-ordered composite indexes, adds ascending/descending Turkish-aware sort indexes, and builds a Turkish-normalized FTS5 trigram index for substring searches across league and team names. Queries shorter than three Unicode characters retain the legacy scan fallback.


The library exposes `query_matches`. Open the candidate database read-only in the consuming program:

```rust
use exor_engine::query::{
    query_matches, MatchFilter, OddsFilter, SortDirection, SortField,
};
use rusqlite::{Connection, OpenFlags};

let conn = Connection::open_with_flags(
    "dist/exor-rust-import-candidate.db",
    OpenFlags::SQLITE_OPEN_READ_ONLY,
)?;

let filter = MatchFilter {
    date_from: Some("2025-01-01".to_string()),
    date_to: Some("2025-07-08".to_string()),
    odds: Some(OddsFilter {
        ordinal: 0,
        min: Some(1.50),
        max: Some(2.50),
    }),
    ..Default::default()
};

let result = query_matches(
    &conn,
    &filter,
    SortField::Date,
    SortDirection::Asc,
    100,
    0,
)?;

println!("Total matches: {}", result.total);
for game in result.matches {
    println!("{} | {} - {}", game.date, game.home_team, game.away_team);
}
```

All user-provided filter values are bound as SQL parameters. Sort expressions are selected from closed Rust enums, not interpolated from user text. Page size is clamped to 1–1000 rows.

## Run the local read-only API

The API server requires an imported and normalized candidate database. It does not modify the database and binds to loopback only.

```powershell
.\rust-engine\start-server.ps1
```

The launcher resolves paths relative to the repository, verifies the candidate database, and starts the optimized server. For a custom database or port:

```powershell
.\rust-engine\start-server.ps1 -DatabasePath .\dist\exor-rust-import-candidate.db -BindAddress 127.0.0.1:8010
```

The equivalent direct Cargo command is:

```powershell
cargo run --release --manifest-path rust-engine/Cargo.toml --bin exor-server -- .\dist\exor-rust-import-candidate.db
```

Default address: `http://127.0.0.1:8001`. An optional second argument can override the loopback bind address, for example `127.0.0.1:8010`.

Endpoints:

- `GET /health` — server and database status.
- `GET /api/archive/meta` — match, market, and normalized-odds counts plus date range.
- `GET /api/markets` — market ordinal/name list; ordinals 0–255 are marked searchable.
- `GET /api/matches` — filtered, sorted, bounded match pages.
- `GET /api/matches/{id}/odds` — normalized odds for one match.

Example:

```text
http://127.0.0.1:8001/api/matches?date_from=2025-01-01&odds_ordinal=0&odds_min=1.50&limit=50
```

The match endpoint returns all imported metadata fields and the matched odds value when an odds filter is active. League, home-team, away-team, and combined team filters use Turkish-aware partial matching. Full-time and half-time score filters normalize common score separators before exact score comparison.

For browser requests, CORS is restricted to `http://localhost:8000` and `http://127.0.0.1:8000`. Other origins are rejected. The API does not serve static files or replace the existing Python proxy. The Rust archive panel is wired into the EXOR page but remains opt-in; the legacy archive and analysis pipeline remain the default.

## Database safety and scope

- The Rust engine is isolated from the browser application.
- Import defaults to a separate candidate database and refuses existing destinations.
- Normalization requires an explicit existing file and does not create a database by mistake.
- Query examples open the database read-only.
- `exor-date-index-install` is a write-capable diagnostic utility; it requires an explicit existing database path.
- Several `src/bin/exor-*` programs are exploratory audit/benchmark utilities. Review their source and database path before running them; some intentionally open the original archive read-only or contain historical candidate paths.
- No command in this project should be pointed at the application's live database without a separate backup and an explicit decision to do so.

## Current integration status

The importer, normalizer, query library, test suite, full-archive audit, and CI pipeline form a standalone engine. The browser application has an opt-in Rust archive panel. Replacing the complete EXOR analysis/matcher flow and Python proxy, and packaging the app/server into one executable, remain separate rollout phases.


## Use the Rust query panel in EXOR

The Rust query panel is an integrated, read-only archive query view over the candidate SQLite database. It supports date, league, team, score, half-time score, selected-market odds bounds, sorting, and 50-row pagination. It does not replace the legacy 394-column CSV table or change the EXOR matching/analysis pipeline; those paths remain on the existing JavaScript/SQLite implementation until full query parity is demonstrated. It never writes to the candidate database.

1. Import and normalize the archive into the candidate database using the commands above.
2. From the repository root, start the API:

```powershell
.\rust-engine\start-server.ps1
```

The default database is `dist\exor-rust-import-candidate.db`; the API binds only to `127.0.0.1:8001` and opens the database read-only. To use a different candidate database:

```powershell
.\rust-engine\start-server.ps1 -DatabasePath .\dist\another-candidate.db
```

3. Alternatively, start both services from the repository root with `.\start-exor.ps1`. It reuses listeners already bound to ports 8000 and 8001 and opens new PowerShell windows only for missing services.
4. Open `http://localhost:8000/oran.html`. The **RUST MOTORU · ARŞİV SORGUSU** panel is embedded directly in the archive section and connects to `http://127.0.0.1:8001` automatically.

The panel supports date range, Turkish-aware partial league/home-team/away-team filters, normalized full-time and half-time score filters, searchable market selection (the first 256 normalized markets), odds bounds, sorting, and 50-row pagination. Match-page odds are returned in one paged API request rather than one HTTP request per match.

The API currently allows browser origins `http://localhost:8000` and `http://127.0.0.1:8000`. Do not open the page using `file://`. The existing archive table remains available and unchanged if the Rust API is stopped or the candidate database is unavailable.
