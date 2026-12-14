use exor_engine::sqlite::{import_csv_with_source, normalize_odds_values};
use rusqlite::Connection;
use std::error::Error;
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

fn unique_db_path() -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("system clock must be after Unix epoch")
        .as_nanos();

    std::env::temp_dir().join(format!(
        "exor-import-parity-{}-{nonce}.db",
        std::process::id()
    ))
}

fn cleanup(path: &Path) {
    let _ = std::fs::remove_file(path);
    for suffix in ["-wal", "-shm"] {
        let mut sidecar = path.as_os_str().to_os_string();
        sidecar.push(suffix);
        let _ = std::fs::remove_file(PathBuf::from(sidecar));
    }
}

#[test]
fn shared_csv_fixture_preserves_javascript_loader_rows_and_market_columns(
) -> Result<(), Box<dyn Error>> {
    let fixture =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/rust-parity.csv");
    let database = unique_db_path();

    let result = (|| -> Result<(), Box<dyn Error>> {
        let imported = import_csv_with_source(
            BufReader::new(File::open(&fixture)?),
            &database,
            2,
            fixture.file_name().and_then(|name| name.to_str()),
        )?;

        assert_eq!(imported.csv.total_rows, 4);
        assert_eq!(imported.csv.valid_rows, 3);
        assert_eq!(imported.csv.football_rows, 2);
        assert_eq!(imported.imported_matches, 2);

        let mut connection = Connection::open(&database)?;
        let normalized = normalize_odds_values(&mut connection)?;
        assert_eq!(normalized.inserted_odds, 3);

        let matches = {
            let mut statement = connection.prepare(
                "SELECT source_row_ordinal, match_date, home_team, match_name, ht_score, score
                 FROM matches ORDER BY id",
            )?;
            let rows = statement
                .query_map([], |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, String>(5)?,
                    ))
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            rows
        };

        assert_eq!(
            matches,
            vec![
                (
                    2,
                    "2025-01-01".to_string(),
                    "İstanbul, FK".to_string(),
                    "İstanbul, FK - Dep \"A\"\nDerbi".to_string(),
                    "1-0".to_string(),
                    "2-1".to_string(),
                ),
                (
                    4,
                    "2025-01-03".to_string(),
                    "Ev B".to_string(),
                    "Ev B - Dep B".to_string(),
                    "0-0".to_string(),
                    "1-0".to_string(),
                ),
            ]
        );

        let markets = {
            let mut statement = connection.prepare(
                "SELECT ordinal, source_ordinal, name FROM market_columns ORDER BY ordinal",
            )?;
            let rows = statement
                .query_map([], |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            rows
        };

        assert_eq!(
            markets,
            vec![
                (0, 13, "Maç Sonucu | 1".to_string()),
                (1, 14, "Karşılıklı Gol | Var".to_string()),
                (2, 15, "Özel Market".to_string()),
            ]
        );

        let normalized_odds = {
            let mut statement = connection.prepare(
                "SELECT match_id, ordinal, value FROM odds_values ORDER BY match_id, ordinal",
            )?;
            let rows = statement
                .query_map([], |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, f64>(2)?,
                    ))
                })?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            rows
        };

        assert_eq!(normalized_odds.len(), 3);
        assert_eq!((normalized_odds[0].0, normalized_odds[0].1), (1, 0));
        assert!((normalized_odds[0].2 - 1.85).abs() < 1e-12);
        assert_eq!((normalized_odds[1].0, normalized_odds[1].1), (1, 1));
        assert!((normalized_odds[1].2 - 2.10).abs() < 1e-12);
        assert_eq!((normalized_odds[2].0, normalized_odds[2].1), (2, 1));
        assert!((normalized_odds[2].2 - 2.30).abs() < 1e-12);

        let source_records: String = connection.query_row(
            "SELECT value FROM engine_metadata WHERE key = 'source_record_count'",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(source_records, "5");

        let source_filename: String = connection.query_row(
            "SELECT value FROM engine_metadata WHERE key = 'source_filename'",
            [],
            |row| row.get(0),
        )?;
        assert_eq!(source_filename, "rust-parity.csv");

        let integrity: String =
            connection.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
        assert_eq!(integrity, "ok");

        Ok(())
    })();

    cleanup(&database);
    result
}
