use exor_engine::query::{query_matches, MatchFilter, OddsFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;
use std::path::PathBuf;
use std::time::Instant;

const PAGE_SIZE: usize = 100;
const ITERATIONS: usize = 5;
const NORMALIZED_DATE_SQL: &str = "CASE
    WHEN match_date GLOB '????-??-??' THEN match_date
    WHEN match_date GLOB '??/??/????'
    THEN substr(match_date, 7, 4) || '-' ||
         substr(match_date, 4, 2) || '-' ||
         substr(match_date, 1, 2)
    ELSE NULL
END";

struct Scenario {
    name: &'static str,
    filter: MatchFilter,
    sort: SortField,
    direction: SortDirection,
}

fn sample_text(connection: &Connection, sql: &str) -> rusqlite::Result<String> {
    connection
        .query_row(sql, [], |row| row.get::<_, Option<String>>(0))
        .map(|value| value.unwrap_or_default())
}

fn run_scenario(connection: &Connection, scenario: &Scenario) -> Result<(), Box<dyn Error>> {
    let warmup = query_matches(
        connection,
        &scenario.filter,
        scenario.sort,
        scenario.direction,
        PAGE_SIZE,
        0,
    )?;

    let mut samples = Vec::with_capacity(ITERATIONS);
    for _ in 0..ITERATIONS {
        let started = Instant::now();
        let result = query_matches(
            connection,
            &scenario.filter,
            scenario.sort,
            scenario.direction,
            PAGE_SIZE,
            0,
        )?;
        let wall_ms = started.elapsed().as_secs_f64() * 1000.0;

        if result.total != warmup.total {
            return Err(format!(
                "Unstable result count for {}: warmup={}, measured={}",
                scenario.name, warmup.total, result.total
            )
            .into());
        }
        if result.matches.len() > PAGE_SIZE {
            return Err(format!(
                "Page limit exceeded for {}: {} > {}",
                scenario.name,
                result.matches.len(),
                PAGE_SIZE
            )
            .into());
        }
        let warmup_ids: Vec<i64> = warmup.matches.iter().map(|item| item.id).collect();
        let measured_ids: Vec<i64> = result.matches.iter().map(|item| item.id).collect();
        if measured_ids != warmup_ids {
            return Err(format!(
                "Unstable ordered page for {}: warm-up IDs differ from measured IDs",
                scenario.name
            )
            .into());
        }
        samples.push(wall_ms);
    }

    samples.sort_by(f64::total_cmp);
    let average = samples.iter().sum::<f64>() / samples.len() as f64;
    let median = samples[samples.len() / 2];
    let p95 = samples[((samples.len() as f64 * 0.95).ceil() as usize)
        .saturating_sub(1)
        .min(samples.len() - 1)];

    println!(
        "{:<26} total={:<8} page={:<3} avg={:>8.2} ms median={:>8.2} ms p95={:>8.2} ms api_elapsed={:>4} ms",
        scenario.name,
        warmup.total,
        warmup.matches.len(),
        average,
        median,
        p95,
        warmup.elapsed_ms
    );

    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let database_path = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .ok_or("Usage: exor-archive-benchmark <candidate-database-path>")?;

    let database_size = std::fs::metadata(&database_path)?.len();
    let connection = Connection::open_with_flags(&database_path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    let match_count: i64 =
        connection.query_row("SELECT COUNT(*) FROM matches", [], |row| row.get(0))?;
    let market_count: i64 =
        connection.query_row("SELECT COUNT(*) FROM market_columns", [], |row| row.get(0))?;
    let normalized_count: i64 =
        connection.query_row("SELECT COUNT(*) FROM odds_values", [], |row| row.get(0))?;

    let sample_league = sample_text(
        &connection,
        "SELECT league FROM matches
         WHERE league IS NOT NULL AND TRIM(league) <> ''
         ORDER BY id LIMIT 1",
    )?;
    let sample_team = sample_text(
        &connection,
        "SELECT home_team FROM matches
         WHERE home_team IS NOT NULL AND TRIM(home_team) <> ''
         ORDER BY id LIMIT 1",
    )?;
    let sample_score = sample_text(
        &connection,
        "SELECT score FROM matches
         WHERE score IS NOT NULL AND TRIM(score) <> ''
         ORDER BY id LIMIT 1",
    )?;
    let sample_ht_score = sample_text(
        &connection,
        "SELECT ht_score FROM matches
         WHERE ht_score IS NOT NULL AND TRIM(ht_score) <> ''
         ORDER BY id LIMIT 1",
    )?;
    let distinct_dates: i64 = connection.query_row(
        &format!(
            "SELECT COUNT(DISTINCT ({NORMALIZED_DATE_SQL}))
             FROM matches
             WHERE ({NORMALIZED_DATE_SQL}) IS NOT NULL"
        ),
        [],
        |row| row.get(0),
    )?;
    if distinct_dates < 4 {
        return Err(format!(
            "Not enough distinct normalized archive dates for benchmark: {distinct_dates}"
        )
        .into());
    }
    let date_from = sample_text(
        &connection,
        &format!(
            "SELECT ({NORMALIZED_DATE_SQL}) FROM matches
             WHERE ({NORMALIZED_DATE_SQL}) IS NOT NULL
             GROUP BY ({NORMALIZED_DATE_SQL})
             ORDER BY ({NORMALIZED_DATE_SQL})
             LIMIT 1 OFFSET {}",
            distinct_dates / 4
        ),
    )?;
    let date_to = sample_text(
        &connection,
        &format!(
            "SELECT ({NORMALIZED_DATE_SQL}) FROM matches
             WHERE ({NORMALIZED_DATE_SQL}) IS NOT NULL
             GROUP BY ({NORMALIZED_DATE_SQL})
             ORDER BY ({NORMALIZED_DATE_SQL})
             LIMIT 1 OFFSET {}",
            (distinct_dates * 3) / 4
        ),
    )?;
    if date_from.is_empty() || date_to.is_empty() || date_from > date_to {
        return Err("Could not select an ascending normalized date range for benchmark.".into());
    }
    println!("Normalized date benchmark window: {date_from} .. {date_to}");
    let date_filter = MatchFilter {
        date_from: Some(date_from),
        date_to: Some(date_to),
        ..Default::default()
    };

    let scenarios = vec![
        Scenario {
            name: "archive-date-ascending",
            filter: MatchFilter::default(),
            sort: SortField::Date,
            direction: SortDirection::Asc,
        },
        Scenario {
            name: "archive-date-descending",
            filter: MatchFilter::default(),
            sort: SortField::Date,
            direction: SortDirection::Desc,
        },
        Scenario {
            name: "date-window",
            filter: date_filter.clone(),
            sort: SortField::Date,
            direction: SortDirection::Asc,
        },
        Scenario {
            name: "league-turkish-substring",
            filter: MatchFilter {
                league: Some(sample_league),
                ..Default::default()
            },
            sort: SortField::Date,
            direction: SortDirection::Asc,
        },
        Scenario {
            name: "team-turkish-substring",
            filter: MatchFilter {
                team: Some(sample_team),
                ..Default::default()
            },
            sort: SortField::Date,
            direction: SortDirection::Asc,
        },
        Scenario {
            name: "odds-ordinal-0-range",
            filter: MatchFilter {
                odds: Some(OddsFilter {
                    ordinal: 0,
                    min: Some(1.50),
                    max: Some(2.50),
                }),
                ..Default::default()
            },
            sort: SortField::Date,
            direction: SortDirection::Asc,
        },
        Scenario {
            name: "date-plus-odds",
            filter: MatchFilter {
                odds: Some(OddsFilter {
                    ordinal: 0,
                    min: Some(1.50),
                    max: Some(2.50),
                }),
                ..date_filter.clone()
            },
            sort: SortField::Date,
            direction: SortDirection::Asc,
        },
        Scenario {
            name: "league-turkish-sort-ascending",
            filter: MatchFilter::default(),
            sort: SortField::League,
            direction: SortDirection::Asc,
        },
        Scenario {
            name: "home-team-turkish-sort-ascending",
            filter: MatchFilter::default(),
            sort: SortField::HomeTeam,
            direction: SortDirection::Asc,
        },
        Scenario {
            name: "away-team-turkish-sort-descending",
            filter: MatchFilter::default(),
            sort: SortField::AwayTeam,
            direction: SortDirection::Desc,
        },
        Scenario {
            name: "full-time-score",
            filter: MatchFilter {
                score: Some(sample_score),
                ..Default::default()
            },
            sort: SortField::Date,
            direction: SortDirection::Asc,
        },
        Scenario {
            name: "half-time-score",
            filter: MatchFilter {
                ht_score: Some(sample_ht_score),
                ..Default::default()
            },
            sort: SortField::Date,
            direction: SortDirection::Asc,
        },
    ];

    println!("========== EXOR FULL ARCHIVE QUERY BENCHMARK ==========");
    println!("Database: {}", database_path.display());
    println!("Database size: {} bytes", database_size);
    println!("Matches: {match_count}");
    println!("Markets: {market_count}");
    println!("Normalized odds: {normalized_count}");
    println!("Page size: {PAGE_SIZE}; measured iterations: {ITERATIONS}; one warm-up per scenario");
    println!("Timings are read-only query wall times; they exclude HTTP and browser rendering.");
    println!();

    for scenario in &scenarios {
        run_scenario(&connection, scenario)?;
    }

    println!("\nFULL ARCHIVE QUERY BENCHMARK: SUCCESS");
    Ok(())
}
