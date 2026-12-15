use exor_engine::pipeline::process_csv_full_with_delimiter;
use rusqlite::{Connection, OpenFlags};
use std::collections::HashMap;
use std::error::Error;
use std::fs::File;
use std::io::BufReader;
use std::path::PathBuf;

const EXPECTED_MATCHES: i64 = 227_563;
const EXPECTED_MARKETS: i64 = 326;
const EXPECTED_NORMALIZED_ODDS: i64 = 16_800_391;
const EXPECTED_POPULATED_ORDINALS: i64 = 254;
const EXPECTED_SOURCE_BYTES: i64 = 253_978_735;
const MAX_ORDINAL: i64 = 255;
const METADATA_HEADERS: [&str; 13] = [
    "Tarih",
    "Saat",
    "Lig/Sezon",
    "Ev Sahibi",
    "Deplasman",
    "Maç",
    "İY Skor",
    "Skor",
    "Maç Durumu",
    "Maç ID",
    "İddaa Kodu",
    "Kaynak URL",
    "Arşiv Sayfa Durumu",
];

#[derive(Default)]
struct ParityStats {
    source_cells: u64,
    expected_values: u64,
    matched_values: u64,
    missing_values: u64,
    unexpected_values: u64,
    different_values: u64,
}

fn parse_odds(raw: Option<String>) -> Option<f64> {
    let value = raw?;
    let value = value.trim();

    if value.is_empty() || value == "-" {
        return None;
    }

    let normalized = value.replace(',', ".");
    if normalized.matches('.').count() > 1
        || !normalized
            .chars()
            .all(|character| character.is_ascii_digit() || character == '.')
    {
        return None;
    }

    let number = normalized.parse::<f64>().ok()?;
    (number.is_finite() && number > 0.0).then_some(number)
}

fn scalar_i64(connection: &Connection, sql: &str) -> rusqlite::Result<i64> {
    connection.query_row(sql, [], |row| row.get(0))
}

fn metadata(connection: &Connection) -> rusqlite::Result<HashMap<String, String>> {
    let mut statement = connection.prepare("SELECT key, value FROM engine_metadata")?;
    let rows = statement.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    rows.collect()
}

fn audit_source_parity(connection: &Connection) -> Result<ParityStats, Box<dyn Error>> {
    let mut stats = ParityStats::default();

    // Her ordinal ayrı taranır; böylece 16,8 milyon normalize değeri belleğe
    // almadan kaynak CSV hücreleriyle bire bir karşılaştırabiliriz.
    for ordinal in 0..=MAX_ORDINAL {
        let column = format!("c{ordinal:03}");
        let sql = format!(
            "SELECT source.{column}, normalized.value
             FROM match_odds AS source
             LEFT JOIN odds_values AS normalized
               ON normalized.match_id = source.match_id
              AND normalized.ordinal = {ordinal}
             ORDER BY source.match_id"
        );

        let mut statement = connection.prepare(&sql)?;
        let mut rows = statement.query([])?;

        while let Some(row) = rows.next()? {
            let raw: Option<String> = row.get(0)?;
            let actual: Option<f64> = row.get(1)?;
            stats.source_cells += 1;

            match (parse_odds(raw), actual) {
                (Some(expected), Some(actual)) => {
                    stats.expected_values += 1;
                    if actual.is_finite()
                        && (expected - actual).abs() <= expected.abs().max(1.0) * 1e-12
                    {
                        stats.matched_values += 1;
                    } else {
                        stats.different_values += 1;
                    }
                }
                (Some(_), None) => {
                    stats.expected_values += 1;
                    stats.missing_values += 1;
                }
                (None, Some(_)) => stats.unexpected_values += 1,
                (None, None) => {}
            }
        }

        if ordinal % 32 == 31 || ordinal == MAX_ORDINAL {
            println!("Kaynak-normalize karşılaştırması: ordinal {ordinal:03}/{MAX_ORDINAL}");
        }
    }

    Ok(stats)
}

fn audit_imported_rows(
    connection: &Connection,
    source_csv: &std::path::Path,
) -> Result<u64, Box<dyn Error>> {
    let market_columns = {
        let mut statement = connection.prepare(
            "SELECT ordinal, source_ordinal, name
             FROM market_columns
             ORDER BY ordinal",
        )?;
        let rows = statement.query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };

    let odds_select = (0..market_columns.len())
        .map(|ordinal| format!("odds.c{ordinal:03}"))
        .collect::<Vec<_>>()
        .join(", ");
    let sql = format!(
        "SELECT matches.source_row_ordinal,
                matches.match_date, matches.match_time, matches.league,
                matches.home_team, matches.away_team, matches.match_name,
                matches.ht_score, matches.score, matches.match_status,
                matches.external_match_id, matches.iddaa_code,
                matches.source_url, matches.archive_status
                {}
         FROM matches
         LEFT JOIN match_odds AS odds ON odds.match_id = matches.id
         ORDER BY matches.source_row_ordinal",
        if odds_select.is_empty() {
            String::new()
        } else {
            format!(", {odds_select}")
        }
    );

    let mut statement = connection.prepare(&sql)?;
    let mut database_rows = statement.query([])?;
    let mut mismatch: Option<String> = None;
    let mut metadata_indices: Option<Vec<Option<usize>>> = None;
    let mut schema_checked = false;
    let mut checked_rows = 0u64;

    let csv_file = File::open(source_csv)?;
    let csv_stats = process_csv_full_with_delimiter(
        BufReader::new(csv_file),
        b',',
        |headers, selected_indices, row, source_row_ordinal| {
            if mismatch.is_some() {
                return;
            }

            if !schema_checked {
                let indices = METADATA_HEADERS
                    .iter()
                    .map(|name| headers.iter().rposition(|header| header == name))
                    .collect::<Vec<_>>();

                if selected_indices.len() != market_columns.len() {
                    mismatch = Some(format!(
                        "Market column count differs: source={}, database={}",
                        selected_indices.len(),
                        market_columns.len()
                    ));
                    return;
                }

                for (ordinal, &source_index) in selected_indices.iter().enumerate() {
                    let (database_ordinal, database_source_index, database_name) =
                        &market_columns[ordinal];
                    if *database_ordinal != ordinal as i64
                        || *database_source_index != source_index as i64
                        || database_name != &headers[source_index]
                    {
                        mismatch = Some(format!(
                        "Market schema mismatch at ordinal {ordinal}: source index {source_index}, database index {database_source_index}, source name '{}', database name '{}'",
                        headers[source_index], database_name
                    ));
                        return;
                    }
                }

                metadata_indices = Some(indices);
                schema_checked = true;
            }

            let database_row = match database_rows.next() {
                Ok(Some(row)) => row,
                Ok(None) => {
                    mismatch = Some(format!(
                        "CSV contains an extra football row at source ordinal {source_row_ordinal}"
                    ));
                    return;
                }
                Err(error) => {
                    mismatch = Some(format!("Database row read failed: {error}"));
                    return;
                }
            };

            let database_ordinal = match database_row.get::<_, i64>(0) {
                Ok(value) => value,
                Err(error) => {
                    mismatch = Some(format!("Database source ordinal read failed: {error}"));
                    return;
                }
            };
            if database_ordinal != source_row_ordinal as i64 {
                mismatch = Some(format!(
                "Source row order mismatch: CSV ordinal {source_row_ordinal}, database ordinal {database_ordinal}"
            ));
                return;
            }

            for (index, source_index) in metadata_indices.as_ref().unwrap().iter().enumerate() {
                let expected = source_index.map(|column| row[column].clone());
                let actual = match database_row.get::<_, Option<String>>(index + 1) {
                    Ok(value) => value,
                    Err(error) => {
                        mismatch = Some(format!(
                            "Metadata field '{}' could not be read: {error}",
                            METADATA_HEADERS[index]
                        ));
                        return;
                    }
                };
                if actual != expected {
                    mismatch = Some(format!(
                    "Metadata mismatch at source ordinal {source_row_ordinal}, field '{}': CSV={expected:?}, database={actual:?}",
                    METADATA_HEADERS[index]
                ));
                    return;
                }
            }

            for (ordinal, &source_index) in selected_indices.iter().enumerate() {
                let expected = if row[source_index].is_empty() {
                    None
                } else {
                    Some(row[source_index].clone())
                };
                let actual = match database_row.get::<_, Option<String>>(14 + ordinal) {
                    Ok(value) => value,
                    Err(error) => {
                        mismatch = Some(format!(
                        "Market value could not be read at source ordinal {source_row_ordinal}, market {ordinal}: {error}"
                    ));
                        return;
                    }
                };
                if actual != expected {
                    mismatch = Some(format!(
                    "Market value mismatch at source ordinal {source_row_ordinal}, market {ordinal}: CSV={expected:?}, database={actual:?}"
                ));
                    return;
                }
            }

            checked_rows += 1;
        },
    )?;

    if let Some(error) = mismatch {
        return Err(error.into());
    }
    if !schema_checked {
        return Err("Source CSV contained no eligible football rows.".into());
    }
    if checked_rows != csv_stats.football_rows as u64 {
        return Err(format!(
            "CSV callback count mismatch: checked={checked_rows}, parser={}",
            csv_stats.football_rows
        )
        .into());
    }
    if database_rows.next()?.is_some() {
        return Err("Database contains extra imported rows not present in the source CSV.".into());
    }

    Ok(checked_rows)
}

fn main() -> Result<(), Box<dyn Error>> {
    let database_path = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .ok_or("Usage: exor-archive-audit <candidate-database-path> <source-csv-path>")?;
    let source_csv = std::env::args_os()
        .nth(2)
        .map(PathBuf::from)
        .ok_or("Usage: exor-archive-audit <candidate-database-path> <source-csv-path>")?;
    if !source_csv.is_file() {
        return Err(format!("Source CSV not found: {}", source_csv.display()).into());
    }

    let connection = Connection::open_with_flags(&database_path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    exor_engine::query::register_query_functions(&connection)?;

    let integrity: Vec<String> = {
        let mut statement = connection.prepare("PRAGMA integrity_check")?;
        let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };
    if integrity.len() != 1 || integrity[0] != "ok" {
        return Err(format!("SQLite integrity_check failed: {}", integrity.join(" | ")).into());
    }

    let matches = scalar_i64(&connection, "SELECT COUNT(*) FROM matches")?;
    let source_odds_rows = scalar_i64(&connection, "SELECT COUNT(*) FROM match_odds")?;
    let market_columns = scalar_i64(&connection, "SELECT COUNT(*) FROM market_columns")?;
    let normalized_odds = scalar_i64(&connection, "SELECT COUNT(*) FROM odds_values")?;
    let fts_rows = scalar_i64(&connection, "SELECT COUNT(*) FROM matches_fts")?;
    let missing_normalized_scores = scalar_i64(
        &connection,
        "SELECT COUNT(*) FROM matches WHERE score_norm IS NULL OR ht_score_norm IS NULL",
    )?;
    let normalized_score_indexes = scalar_i64(
        &connection,
        "SELECT COUNT(*) FROM sqlite_master
         WHERE type = 'index' AND tbl_name = 'matches'
           AND name IN (
             'idx_matches_score_norm_date_asc', 'idx_matches_score_norm_date_desc',
             'idx_matches_ht_score_norm_date_asc', 'idx_matches_ht_score_norm_date_desc'
           )",
    )?;
    let sort_indexes = scalar_i64(
        &connection,
        "SELECT COUNT(*) FROM sqlite_master
         WHERE type = 'index' AND tbl_name = 'matches'
           AND name IN (
             'idx_matches_legacy_date_sort', 'idx_matches_legacy_date_sort_desc',
             'idx_matches_league_sort_asc', 'idx_matches_league_sort_desc',
             'idx_matches_home_team_sort_asc', 'idx_matches_home_team_sort_desc',
             'idx_matches_away_team_sort_asc', 'idx_matches_away_team_sort_desc',
             'idx_matches_score_norm_date_asc', 'idx_matches_score_norm_date_desc',
             'idx_matches_ht_score_norm_date_asc', 'idx_matches_ht_score_norm_date_desc'
           )",
    )?;
    let (distinct_ordinals, min_ordinal, max_ordinal): (i64, Option<i64>, Option<i64>) = connection
        .query_row(
            "SELECT COUNT(DISTINCT ordinal), MIN(ordinal), MAX(ordinal) FROM odds_values",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;
    let invalid_odds = scalar_i64(
        &connection,
        "SELECT COUNT(*) FROM odds_values
         WHERE ordinal < 0 OR ordinal > 255
            OR value IS NULL OR value <= 0",
    )?;
    let index_count = scalar_i64(
        &connection,
        "SELECT COUNT(*) FROM sqlite_master
         WHERE type = 'index' AND tbl_name = 'odds_values'
           AND name IN ('idx_odds_values_lookup', 'idx_odds_values_match')",
    )?;
    let foreign_key_errors = {
        let mut statement = connection.prepare("PRAGMA foreign_key_check")?;
        let rows = statement.query_map([], |_| Ok(()))?;
        rows.count() as i64
    };
    let unique_source_ordinals = scalar_i64(
        &connection,
        "SELECT COUNT(DISTINCT source_row_ordinal) FROM matches",
    )?;
    let max_source_ordinal =
        scalar_i64(&connection, "SELECT MAX(source_row_ordinal) FROM matches")?;

    let metadata = metadata(&connection)?;
    let get = |key: &str| metadata.get(key).map(String::as_str).unwrap_or("");
    let source_bytes = get("source_size_bytes").parse::<i64>()?;
    let imported_matches = get("imported_match_count").parse::<i64>()?;
    let source_record_count = get("source_record_count").parse::<i64>()?;
    let fingerprint = get("source_fingerprint");

    let mut failures = Vec::new();
    let checks = [
        ("matches", matches == EXPECTED_MATCHES),
        ("raw match odds rows", source_odds_rows == EXPECTED_MATCHES),
        ("market columns", market_columns == EXPECTED_MARKETS),
        (
            "normalized odds",
            normalized_odds == EXPECTED_NORMALIZED_ODDS,
        ),
        (
            "populated ordinal range",
            distinct_ordinals == EXPECTED_POPULATED_ORDINALS
                && min_ordinal == Some(0)
                && max_ordinal == Some(MAX_ORDINAL),
        ),
        ("invalid normalized odds", invalid_odds == 0),
        ("normalized odds indexes", index_count == 2),
        ("FTS5 trigram index rows", fts_rows == EXPECTED_MATCHES),
        ("normalized score fields", missing_normalized_scores == 0),
        ("normalized score indexes", normalized_score_indexes == 4),
        ("legacy sort indexes", sort_indexes == 12),
        ("foreign key errors", foreign_key_errors == 0),
        (
            "unique source row ordinals",
            unique_source_ordinals == EXPECTED_MATCHES,
        ),
        (
            "source row range",
            max_source_ordinal <= source_record_count,
        ),
        ("schema version", get("schema_version") == "5"),
        ("source filename", get("source_filename") == "birlesik.csv"),
        (
            "source fingerprint algorithm",
            get("source_fingerprint_algorithm") == "fnv1a64-v1",
        ),
        (
            "source fingerprint format",
            fingerprint.len() == 16 && u64::from_str_radix(fingerprint, 16).is_ok(),
        ),
        ("source size", source_bytes == EXPECTED_SOURCE_BYTES),
        ("metadata match count", imported_matches == EXPECTED_MATCHES),
    ];

    println!("========== EXOR FULL ARCHIVE AUDIT ==========");
    println!("Database: {}", database_path.display());
    println!("SQLite integrity: ok");
    println!("Matches: {matches}");
    println!("Raw odds rows: {source_odds_rows}");
    println!("Market columns: {market_columns}");
    println!("Normalized odds: {normalized_odds}");
    println!("FTS5 indexed rows: {fts_rows}");
    println!("Rows with missing normalized scores: {missing_normalized_scores}");
    println!("Normalized score indexes: {normalized_score_indexes}");
    println!("Legacy sort indexes: {sort_indexes}");
    println!("Populated ordinals: {distinct_ordinals} ({min_ordinal:?}..{max_ordinal:?})");
    println!("Invalid normalized odds: {invalid_odds}");
    println!("Odds indexes: {index_count}");
    println!("Foreign key errors: {foreign_key_errors}");
    println!("Source row ordinal range: 2..{max_source_ordinal}");
    println!("Source records including header: {source_record_count}");
    println!("Source filename: {}", get("source_filename"));
    println!("Source bytes: {source_bytes}");
    println!("Source fingerprint: {fingerprint}");

    for (name, passed) in checks {
        println!("{} {name}", if passed { "PASS" } else { "FAIL" });
        if !passed {
            failures.push(name);
        }
    }

    println!("\n========== ORDERED SOURCE CSV ROW PARITY ==========");
    let verified_rows = audit_imported_rows(&connection, &source_csv)?;
    println!("Ordered source rows verified: {verified_rows}");
    if verified_rows != matches as u64 {
        failures.push("ordered source row parity");
    }

    println!("\n========== 256 MARKET SOURCE PARITY ==========");
    let parity = audit_source_parity(&connection)?;
    println!("Source cells: {}", parity.source_cells);
    println!("Expected numeric values: {}", parity.expected_values);
    println!("Matched values: {}", parity.matched_values);
    println!("Missing values: {}", parity.missing_values);
    println!("Unexpected values: {}", parity.unexpected_values);
    println!("Different values: {}", parity.different_values);

    let expected_cells = EXPECTED_MATCHES as u64 * (MAX_ORDINAL as u64 + 1);
    if parity.source_cells != expected_cells {
        failures.push("source cell count");
    }
    if parity.expected_values != EXPECTED_NORMALIZED_ODDS as u64
        || parity.matched_values != parity.expected_values
        || parity.missing_values != 0
        || parity.unexpected_values != 0
        || parity.different_values != 0
    {
        failures.push("source-to-normalized odds parity");
    }

    println!("\n========== FINAL RESULT ==========");
    if failures.is_empty() {
        println!("FULL ARCHIVE AUDIT: SUCCESS");
        Ok(())
    } else {
        println!("FULL ARCHIVE AUDIT: FAILED");
        println!("Failed checks: {}", failures.join(", "));
        Err("Full archive audit failed; see failed checks above.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::{audit_imported_rows, parse_odds};
    use exor_engine::sqlite::{import_csv_with_source, normalize_odds_values};
    use rusqlite::Connection;
    use std::fs;
    use std::io::BufReader;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn parses_supported_decimal_formats() {
        assert_eq!(parse_odds(Some("1.85".to_string())), Some(1.85));
        assert_eq!(parse_odds(Some("1,85".to_string())), Some(1.85));
        assert_eq!(parse_odds(Some(" 2.10 ".to_string())), Some(2.10));
    }

    #[test]
    fn rejects_empty_non_positive_and_malformed_odds() {
        for value in ["", "-", "0", "-1.5", "NaN", "inf", "1.2.3", "1e2"] {
            assert_eq!(parse_odds(Some(value.to_string())), None, "{value}");
        }
        assert_eq!(parse_odds(None), None);
    }

    #[test]
    fn verifies_ordered_metadata_and_every_raw_market_cell_against_csv() {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let base = std::env::temp_dir().join(format!("exor-source-parity-{nonce}"));
        let csv_path = base.with_extension("csv");
        let database_path = base.with_extension("db");
        let csv = concat!(
            "Tarih,Saat,Lig/Sezon,Ev Sahibi,Deplasman,Maç,İY Skor,Skor,Maç Durumu,Maç ID,İddaa Kodu,Kaynak URL,Arşiv Sayfa Durumu,Maç Sonucu | 1,Karşılıklı Gol | Var\n",
            "2025-01-01,12:00,Lig A,Ev A,Dep A,Ev A - Dep A,1-0,2-0,FT,ext-1,code-1,https://source/1,complete,\"1,85\",2.10\n",
            "malformed,width\n",
            "2025-01-03,14:00,Lig A,Ev X,Dep X,Ev X - Dep X,0-0,0-0,FT,ext-x,code-x,https://source/x,complete,,\n",
            "2025-01-04,15:00,Lig B,Ev B,Dep B,Ev B - Dep B,0-0,1-0,FT,ext-2,code-2,https://source/2,complete,,2.25\n"
        );

        fs::write(&csv_path, csv).unwrap();
        let file = fs::File::open(&csv_path).unwrap();
        let imported =
            import_csv_with_source(BufReader::new(file), &database_path, 1, Some("fixture.csv"))
                .unwrap();
        assert_eq!(imported.imported_matches, 3);

        let mut connection = Connection::open(&database_path).unwrap();
        let normalized = normalize_odds_values(&mut connection).unwrap();
        assert_eq!(normalized.inserted_odds, 3);
        assert_eq!(audit_imported_rows(&connection, &csv_path).unwrap(), 3);

        drop(connection);
        let _ = fs::remove_file(&database_path);
        let _ = fs::remove_file(database_path.with_extension("csv"));
        let mut wal = database_path.as_os_str().to_os_string();
        wal.push("-wal");
        let _ = fs::remove_file(std::path::PathBuf::from(wal));
        let mut shm = database_path.as_os_str().to_os_string();
        shm.push("-shm");
        let _ = fs::remove_file(std::path::PathBuf::from(shm));
        let _ = fs::remove_file(csv_path);
    }
}
