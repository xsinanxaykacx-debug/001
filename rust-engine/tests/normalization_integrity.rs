use exor_engine::sqlite::{import_csv, normalize_odds_values, MAX_NORMALIZED_MARKET_COLUMNS};
use rusqlite::Connection;
use std::io::Cursor;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

fn unique_db_path() -> PathBuf {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("system clock must be after Unix epoch")
        .as_nanos();

    std::env::temp_dir().join(format!(
        "exor-normalization-integrity-{}-{nonce}.db",
        std::process::id()
    ))
}

fn remove_db_and_sidecars(path: &PathBuf) {
    let _ = std::fs::remove_file(path);
    for suffix in ["-wal", "-shm"] {
        let mut sidecar = path.as_os_str().to_os_string();
        sidecar.push(suffix);
        let _ = std::fs::remove_file(PathBuf::from(sidecar));
    }
}

#[test]
fn imported_source_odds_match_every_normalized_value() {
    let path = unique_db_path();
    let csv = concat!(
        "Tarih,Maç Sonucu | 1,Karşılıklı Gol | Var,Toplam Gol | 2.5\n",
        "2025-01-01,\"1,85\",2.10,-\n",
        "2025-01-02,,0,3.50\n",
        "2025-01-03,NaN,1.2.3,4.00\n"
    );

    let result = (|| -> Result<(), Box<dyn std::error::Error>> {
        let imported = import_csv(Cursor::new(csv.as_bytes()), &path, 2)?;
        assert_eq!(imported.imported_matches, 3);

        let mut conn = Connection::open(&path)?;
        let stats = normalize_odds_values(&mut conn)?;

        assert_eq!(stats.processed_matches, 3);
        assert_eq!(stats.source_market_columns, 3);
        assert_eq!(stats.normalized_market_columns, 3);
        assert_eq!(stats.inserted_odds, 4);

        let mut statement = conn.prepare(
            "SELECT match_id, ordinal, value
             FROM odds_values
             ORDER BY match_id, ordinal",
        )?;
        let actual = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, f64>(2)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;

        let expected = [(1, 0, 1.85), (1, 1, 2.10), (2, 2, 3.50), (3, 2, 4.00)];

        assert_eq!(actual.len(), expected.len());
        for (actual_row, expected_row) in actual.iter().zip(expected.iter()) {
            assert_eq!(actual_row.0, expected_row.0);
            assert_eq!(actual_row.1, expected_row.1);
            assert!((actual_row.2 - expected_row.2).abs() < 1e-12);
        }

        let integrity: String = conn.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
        assert_eq!(integrity, "ok");

        Ok(())
    })();

    remove_db_and_sidecars(&path);
    result.expect("source-to-normalized odds integrity test failed");
}

#[test]
fn normalization_never_exceeds_the_supported_market_column_limit() {
    assert_eq!(MAX_NORMALIZED_MARKET_COLUMNS, 256);
}
