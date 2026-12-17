use std::error::Error;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};

use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection};

use crate::pipeline::{process_csv_full, process_csv_full_with_delimiter, CsvStats};

#[derive(Debug)]
pub struct ImportStats {
    pub csv: CsvStats,
    pub imported_matches: usize,
    pub normalized_odds: NormalizeStats,
    pub database_path: String,
}

pub const MAX_NORMALIZED_MARKET_COLUMNS: usize = 256;
pub const SQLITE_SCHEMA_VERSION: &str = "6";

struct FingerprintingReader<R> {
    inner: R,
    fingerprint: u64,
    bytes_read: u64,
}

impl<R> FingerprintingReader<R> {
    fn new(inner: R) -> Self {
        Self {
            inner,
            fingerprint: 0xcbf29ce484222325,
            bytes_read: 0,
        }
    }

    fn fingerprint(&self) -> u64 {
        self.fingerprint
    }

    fn bytes_read(&self) -> u64 {
        self.bytes_read
    }
}

impl<R: Read> Read for FingerprintingReader<R> {
    fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
        let count = self.inner.read(buffer)?;
        for byte in &buffer[..count] {
            self.fingerprint ^= u64::from(*byte);
            self.fingerprint = self.fingerprint.wrapping_mul(0x100000001b3);
        }
        self.bytes_read += count as u64;
        Ok(count)
    }
}

#[derive(Debug, Default)]
pub struct NormalizeStats {
    pub processed_matches: u64,
    pub source_market_columns: usize,
    pub normalized_market_columns: usize,
    pub inserted_odds: u64,
}

fn parse_odds(raw: Option<String>) -> Option<f64> {
    let text = raw?;
    let text = text.trim();

    if text.is_empty() || text == "-" {
        return None;
    }

    let normalized = text.replace(',', ".");
    if normalized.matches('.').count() > 1
        || !normalized
            .chars()
            .all(|character| character.is_ascii_digit() || character == '.')
    {
        return None;
    }

    let value: f64 = normalized.parse().ok()?;
    (value.is_finite() && value > 0.0).then_some(value)
}

/// Convert the imported wide odds table into the normalized table used by query_matches.
/// The first 256 market columns are normalized to match the current OddsFilter ordinal range.
pub fn normalize_odds_values(conn: &mut Connection) -> Result<NormalizeStats, Box<dyn Error>> {
    crate::query::register_query_functions(conn)?;

    let ordinals = {
        let mut statement = conn.prepare("SELECT ordinal FROM market_columns ORDER BY ordinal")?;
        let rows = statement.query_map([], |row| row.get::<_, i64>(0))?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };

    if ordinals.is_empty() {
        return Err("market_columns tablosunda aktarilacak market bulunamadi.".into());
    }

    if ordinals
        .iter()
        .enumerate()
        .any(|(index, ordinal)| *ordinal != index as i64)
    {
        return Err(
            "market_columns ordinal degerleri 0'dan baslayarak kesintisiz olmalidir.".into(),
        );
    }

    let table_exists: bool = conn.query_row(
        "SELECT EXISTS(
            SELECT 1 FROM sqlite_master
            WHERE type = 'table' AND name = 'odds_values'
        )",
        [],
        |row| row.get(0),
    )?;

    if table_exists {
        return Err("odds_values tablosu zaten mevcut; mevcut normalizasyon korunuyor.".into());
    }

    let normalized_market_columns = ordinals.len().min(MAX_NORMALIZED_MARKET_COLUMNS);
    let select_columns = (0..normalized_market_columns)
        .map(|ordinal| format!("c{ordinal:03}"))
        .collect::<Vec<_>>()
        .join(", ");
    let select_sql = format!("SELECT match_id, {select_columns} FROM match_odds ORDER BY match_id");

    let mut stats = NormalizeStats {
        source_market_columns: ordinals.len(),
        normalized_market_columns,
        ..Default::default()
    };

    let transaction = conn.transaction()?;
    transaction.execute_batch(
        "CREATE TABLE odds_values (
            match_id INTEGER NOT NULL,
            ordinal INTEGER NOT NULL,
            value REAL NOT NULL,
            PRIMARY KEY (match_id, ordinal)
        );",
    )?;

    {
        let mut source = transaction.prepare(&select_sql)?;
        let mut rows = source.query([])?;
        let mut insert = transaction.prepare(
            "INSERT INTO odds_values (match_id, ordinal, value)
             VALUES (?1, ?2, ?3)",
        )?;

        while let Some(row) = rows.next()? {
            let match_id: i64 = row.get(0)?;
            stats.processed_matches += 1;

            for ordinal in 0..normalized_market_columns {
                let raw: Option<String> = row.get(ordinal + 1)?;
                if let Some(value) = parse_odds(raw) {
                    insert.execute(params![match_id, ordinal as i64, value])?;
                    stats.inserted_odds += 1;
                }
            }
        }
    }

    transaction.execute_batch(
        "CREATE INDEX idx_odds_values_lookup
             ON odds_values (ordinal, value, match_id);
         CREATE INDEX idx_odds_values_match
             ON odds_values (ordinal, match_id, value);",
    )?;
    transaction.commit()?;
    conn.execute_batch("PRAGMA optimize;")?;

    Ok(stats)
}

fn metadata_indices(headers: &[String]) -> Vec<Option<usize>> {
    let aliases: [&[&str]; 13] = [
        &["Tarih"],
        &["Saat"],
        &["Lig", "Lig/Sezon"],
        &["Ev Sahibi"],
        &["Deplasman"],
        &["Maç"],
        &["1y Skor", "İY Skor"],
        &["Ms Skor", "Skor"],
        &["Maç Durumu"],
        &["Maç ID"],
        &["İddaa Kodu"],
        &["Kaynak URL"],
        &["Arşiv Sayfa Durumu"],
    ];
    aliases
        .iter()
        .map(|names| {
            headers.iter().enumerate().rev().find_map(|(i, h)| {
                let value = h.trim().trim_start_matches('\u{feff}');
                names
                    .iter()
                    .any(|name| value.eq_ignore_ascii_case(name))
                    .then_some(i)
            })
        })
        .collect()
}

fn create_schema(
    conn: &mut Connection,
    headers: &[String],
    market_indices: &[usize],
) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;

    tx.execute_batch(
        "
        CREATE TABLE matches (
            id INTEGER PRIMARY KEY,
            source_row_ordinal INTEGER NOT NULL UNIQUE,
            match_date TEXT,
            match_time TEXT,
            league TEXT,
            home_team TEXT,
            away_team TEXT,
            match_name TEXT,
            ht_score TEXT,
            score TEXT,
            ht_score_norm TEXT NOT NULL,
            score_norm TEXT NOT NULL,
            match_status TEXT,
            external_match_id TEXT,
            iddaa_code TEXT,
            source_url TEXT,
            archive_status TEXT
        );

        CREATE TABLE market_columns (
            ordinal INTEGER PRIMARY KEY,
            source_ordinal INTEGER NOT NULL,
            name TEXT NOT NULL
        );

        CREATE TABLE engine_metadata (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        ",
    )?;

    {
        let mut stmt = tx.prepare(
            "INSERT INTO market_columns (ordinal, source_ordinal, name)
             VALUES (?1, ?2, ?3)",
        )?;

        for (ordinal, &source_index) in market_indices.iter().enumerate() {
            stmt.execute((
                ordinal as i64,
                source_index as i64,
                headers[source_index].as_str(),
            ))?;
        }
    }

    let market_definitions = market_indices
        .iter()
        .enumerate()
        .map(|(i, _)| format!("c{:03} TEXT", i))
        .collect::<Vec<_>>()
        .join(", ");

    let odds_sql = format!(
        "CREATE TABLE match_odds (
            match_id INTEGER PRIMARY KEY REFERENCES matches(id)
            {}
        );",
        if market_definitions.is_empty() {
            String::new()
        } else {
            format!(", {}", market_definitions)
        }
    );

    // Keep every source CSV column, including metadata and headers currently
    // excluded from the legacy market-only pipeline. Generated identifiers avoid
    // collisions from duplicate or non-SQL-safe source header names.
    let source_definitions = (0..headers.len())
        .map(|i| format!("c{:03} TEXT NOT NULL", i))
        .collect::<Vec<_>>()
        .join(", ");

    tx.execute_batch(
        "CREATE TABLE source_columns (
            source_ordinal INTEGER PRIMARY KEY,
            name TEXT NOT NULL
        );",
    )?;

    {
        let mut source_column_stmt =
            tx.prepare("INSERT INTO source_columns (source_ordinal, name) VALUES (?1, ?2)")?;
        for (source_ordinal, name) in headers.iter().enumerate() {
            source_column_stmt.execute((source_ordinal as i64, name.as_str()))?;
        }
    }

    let source_values_sql = format!(
        "CREATE TABLE match_source_values (
            match_id INTEGER PRIMARY KEY REFERENCES matches(id),
            {}
        );",
        source_definitions
    );

    tx.execute_batch(&odds_sql)?;
    tx.execute_batch(&source_values_sql)?;
    tx.commit()
}

fn flush_batch(
    conn: &mut Connection,
    batch: &[(usize, Vec<String>)],
    meta_indices: &[Option<usize>],
    market_indices: &[usize],
    source_column_count: usize,
) -> rusqlite::Result<()> {
    if batch.is_empty() {
        return Ok(());
    }

    let tx = conn.transaction()?;

    let match_sql = "
        INSERT INTO matches (
            source_row_ordinal, match_date, match_time, league, home_team, away_team,
            match_name, ht_score, score, ht_score_norm, score_norm,
            match_status, external_match_id, iddaa_code, source_url, archive_status
        ) VALUES (
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        )
    ";

    let odds_columns = market_indices
        .iter()
        .enumerate()
        .map(|(i, _)| format!("c{:03}", i))
        .collect::<Vec<_>>()
        .join(", ");

    let odds_placeholders = (0..market_indices.len())
        .map(|_| "?")
        .collect::<Vec<_>>()
        .join(", ");

    let odds_sql = if market_indices.is_empty() {
        "INSERT INTO match_odds (match_id) VALUES (?)".to_string()
    } else {
        format!(
            "INSERT INTO match_odds (match_id, {}) VALUES (?, {})",
            odds_columns, odds_placeholders
        )
    };

    let source_columns = (0..source_column_count)
        .map(|i| format!("c{:03}", i))
        .collect::<Vec<_>>()
        .join(", ");
    let source_placeholders = (0..=source_column_count)
        .map(|_| "?")
        .collect::<Vec<_>>()
        .join(", ");
    let source_sql = format!(
        "INSERT INTO match_source_values (match_id, {}) VALUES ({})",
        source_columns, source_placeholders
    );

    {
        let mut match_stmt = tx.prepare(match_sql)?;
        let mut odds_stmt = tx.prepare(&odds_sql)?;
        let mut source_stmt = tx.prepare(&source_sql)?;

        for (source_row_ordinal, row) in batch {
            let mut metadata_values = Vec::with_capacity(16);
            metadata_values.push(Value::Integer(*source_row_ordinal as i64));
            for (field_no, index) in meta_indices.iter().take(8).enumerate() {
                let value = match index {
                    Some(i) => Some(row[*i].clone()),
                    None if field_no == 5 => {
                        let home = meta_indices[3].map(|i| row[i].as_str()).unwrap_or("");
                        let away = meta_indices[4].map(|i| row[i].as_str()).unwrap_or("");
                        Some(if home.is_empty() || away.is_empty() {
                            String::new()
                        } else {
                            format!("{} - {}", home, away)
                        })
                    }
                    _ => None,
                };
                metadata_values.push(value.map(Value::Text).unwrap_or(Value::Null));
            }
            let ht_score_norm = meta_indices[6]
                .map(|index| crate::score_normalize(&row[index]))
                .unwrap_or_default();
            let score_norm = meta_indices[7]
                .map(|index| crate::score_normalize(&row[index]))
                .unwrap_or_default();
            metadata_values.push(Value::Text(ht_score_norm));
            metadata_values.push(Value::Text(score_norm));
            metadata_values.extend(meta_indices.iter().skip(8).map(|index| match index {
                Some(i) => Value::Text(row[*i].clone()),
                None => Value::Null,
            }));

            match_stmt.execute(params_from_iter(metadata_values.iter()))?;

            let match_id = tx.last_insert_rowid();

            let mut odds_values = Vec::with_capacity(market_indices.len() + 1);
            odds_values.push(Value::Integer(match_id));

            for &index in market_indices {
                if row[index].is_empty() {
                    odds_values.push(Value::Null);
                } else {
                    odds_values.push(Value::Text(row[index].clone()));
                }
            }

            odds_stmt.execute(params_from_iter(odds_values.iter()))?;

            let mut source_values = Vec::with_capacity(source_column_count + 1);
            source_values.push(Value::Integer(match_id));
            source_values.extend(
                row.iter()
                    .take(source_column_count)
                    .cloned()
                    .map(Value::Text),
            );
            source_stmt.execute(params_from_iter(source_values.iter()))?;
        }
    }

    tx.commit()
}

fn import_csv_inner<R: BufRead>(
    reader: R,
    database_path: &Path,
    batch_size: usize,
    source_filename: Option<&str>,
    delimiter: u8,
    include_every_valid_row: bool,
) -> Result<ImportStats, Box<dyn Error>> {
    if database_path.exists() {
        return Err(format!(
            "Veritabanı zaten mevcut; üzerine yazılmadı: {}",
            database_path.display()
        )
        .into());
    }

    if batch_size == 0 {
        return Err("Batch boyutu sıfır olamaz.".into());
    }

    if let Some(parent) = database_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }

    let mut conn = Connection::open(database_path)?;

    conn.execute_batch(
        "
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA temp_store = MEMORY;
        PRAGMA cache_size = -65536;
        PRAGMA foreign_keys = ON;
        ",
    )?;

    let mut schema_created = false;
    let mut saved_error: Option<String> = None;
    let mut batch: Vec<(usize, Vec<String>)> = Vec::with_capacity(batch_size);
    let mut imported_matches = 0usize;
    let mut saved_market_indices: Vec<usize> = Vec::new();
    let mut saved_meta_indices: Vec<Option<usize>> = Vec::new();
    let mut saved_source_column_count = 0usize;

    let mut fingerprint_reader =
        BufReader::with_capacity(1024 * 1024, FingerprintingReader::new(reader));
    let handle_row = |headers: &[String],
                      market_indices: &[usize],
                      row: &[String],
                      source_row_ordinal: usize| {
        if saved_error.is_some() {
            return;
        }

        if !schema_created {
            saved_market_indices = market_indices.to_vec();
            saved_meta_indices = metadata_indices(headers);
            saved_source_column_count = headers.len();

            // SQLite supports at most 2000 columns per table by default.
            // One additional match_id column is used in match_source_values.
            if saved_source_column_count > 1999 {
                saved_error = Some(format!(
                    "CSV sütun sayısı SQLite sınırını aşıyor: {} (en fazla 1999).",
                    saved_source_column_count
                ));
                return;
            }

            if let Err(error) = create_schema(&mut conn, headers, &saved_market_indices) {
                saved_error = Some(error.to_string());
                return;
            }

            schema_created = true;
        }

        let normalized_row = row
            .iter()
            .map(|value| value.replace("\r\n", "\n").replace('\r', "\n"))
            .collect::<Vec<String>>();

        batch.push((source_row_ordinal, normalized_row));

        if batch.len() >= batch_size {
            match flush_batch(
                &mut conn,
                &batch,
                &saved_meta_indices,
                &saved_market_indices,
                saved_source_column_count,
            ) {
                Ok(()) => {
                    imported_matches += batch.len();
                    batch.clear();
                }
                Err(error) => {
                    saved_error = Some(error.to_string());
                }
            }
        }
    };

    let csv_stats = if include_every_valid_row {
        process_csv_full_with_delimiter(&mut fingerprint_reader, delimiter, handle_row)?
    } else {
        process_csv_full(&mut fingerprint_reader, handle_row)?
    };

    if let Some(error) = saved_error {
        return Err(format!("SQLite aktarım hatası: {}", error).into());
    }

    let source_fingerprint = fingerprint_reader.get_ref().fingerprint();
    let source_bytes = fingerprint_reader.get_ref().bytes_read();

    if !schema_created {
        return Err("CSV içinde aktarılabilir futbol maçı bulunamadı.".into());
    }

    if !batch.is_empty() {
        flush_batch(
            &mut conn,
            &batch,
            &saved_meta_indices,
            &saved_market_indices,
            saved_source_column_count,
        )?;
        imported_matches += batch.len();
        batch.clear();
    }

    let imported_at_unix_seconds = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)?
        .as_secs();
    let metadata = [
        ("schema_version", SQLITE_SCHEMA_VERSION.to_string()),
        (
            "source_filename",
            source_filename.unwrap_or_default().to_string(),
        ),
        ("source_fingerprint_algorithm", "fnv1a64-v1".to_string()),
        ("source_fingerprint", format!("{source_fingerprint:016x}")),
        ("source_size_bytes", source_bytes.to_string()),
        (
            "source_record_count",
            (csv_stats.total_rows + 1).to_string(),
        ),
        ("imported_match_count", imported_matches.to_string()),
        (
            "imported_at_unix_seconds",
            imported_at_unix_seconds.to_string(),
        ),
    ];
    for (key, value) in metadata {
        conn.execute(
            "INSERT INTO engine_metadata (key, value) VALUES (?1, ?2)",
            params![key, value],
        )?;
    }

    crate::query::register_query_functions(&conn)?;
    conn.execute_batch(
        "CREATE VIRTUAL TABLE matches_fts USING fts5(
            league, home_team, away_team,
            tokenize='trigram case_sensitive 1'
        );",
    )?;
    conn.execute(
        "INSERT INTO matches_fts (rowid, league, home_team, away_team)
         SELECT id,
                exor_tr_lower(COALESCE(league, '')),
                exor_tr_lower(COALESCE(home_team, '')),
                exor_tr_lower(COALESCE(away_team, ''))
         FROM matches",
        [],
    )?;

    let source_label_ordinal: Option<i64> = conn
        .query_row(
            "SELECT source_ordinal FROM source_columns
             WHERE name = 'Kaynak' ORDER BY source_ordinal DESC LIMIT 1",
            [],
            |row| row.get(0),
        )
        .ok();
    let source_label_expression = source_label_ordinal
        .map(|ordinal| format!("exor_tr_lower(COALESCE(msv.\"c{ordinal:03}\", ''))"))
        .unwrap_or_else(|| "''".to_string());
    conn.execute_batch(
        "CREATE VIRTUAL TABLE matches_metadata_fts USING fts5(
            match_date, match_time, league, home_team, away_team, match_name,
            ht_score, score, match_status, external_match_id, iddaa_code,
            source_url, archive_status, source_label,
            content='',
            tokenize='trigram case_sensitive 1'
        );",
    )?;
    let metadata_fts_sql = format!(
        "INSERT INTO matches_metadata_fts (
            rowid, match_date, match_time, league, home_team, away_team,
            match_name, ht_score, score, match_status, external_match_id,
            iddaa_code, source_url, archive_status, source_label
         )
         SELECT m.id,
                exor_tr_lower(COALESCE(m.match_date, '')),
                exor_tr_lower(COALESCE(m.match_time, '')),
                exor_tr_lower(COALESCE(m.league, '')),
                exor_tr_lower(COALESCE(m.home_team, '')),
                exor_tr_lower(COALESCE(m.away_team, '')),
                exor_tr_lower(COALESCE(m.match_name, '')),
                exor_tr_lower(COALESCE(m.ht_score, '')),
                exor_tr_lower(COALESCE(m.score, '')),
                exor_tr_lower(COALESCE(m.match_status, '')),
                exor_tr_lower(COALESCE(m.external_match_id, '')),
                exor_tr_lower(COALESCE(m.iddaa_code, '')),
                exor_tr_lower(COALESCE(m.source_url, '')),
                exor_tr_lower(COALESCE(m.archive_status, '')),
                {source_label_expression}
         FROM matches m
         LEFT JOIN match_source_values msv ON msv.match_id = m.id"
    );
    conn.execute(&metadata_fts_sql, [])?;

    conn.execute_batch(
        "
        CREATE INDEX idx_matches_date ON matches(match_date);
        CREATE INDEX idx_matches_date_key ON matches (
            CASE
                WHEN match_date GLOB '????-??-??' THEN match_date
                WHEN match_date GLOB '??/??/????'
                THEN substr(match_date, 7, 4) || '-' ||
                     substr(match_date, 4, 2) || '-' ||
                     substr(match_date, 1, 2)
                ELSE NULL
            END
        );
        CREATE INDEX idx_matches_legacy_date_sort ON matches (
            COALESCE(match_date, '') COLLATE EXOR_TR_V2 ASC,
            id ASC
        );
        CREATE INDEX idx_matches_legacy_date_sort_desc ON matches (
            COALESCE(match_date, '') COLLATE EXOR_TR_V2 DESC,
            id ASC
        );
        CREATE INDEX idx_matches_league_sort_asc ON matches (
            COALESCE(league, '') COLLATE EXOR_TR_V2 ASC,
            id ASC
        );
        CREATE INDEX idx_matches_league_sort_desc ON matches (
            COALESCE(league, '') COLLATE EXOR_TR_V2 DESC,
            id ASC
        );
        CREATE INDEX idx_matches_home_team_sort_asc ON matches (
            COALESCE(home_team, '') COLLATE EXOR_TR_V2 ASC,
            id ASC
        );
        CREATE INDEX idx_matches_home_team_sort_desc ON matches (
            COALESCE(home_team, '') COLLATE EXOR_TR_V2 DESC,
            id ASC
        );
        CREATE INDEX idx_matches_away_team_sort_asc ON matches (
            COALESCE(away_team, '') COLLATE EXOR_TR_V2 ASC,
            id ASC
        );
        CREATE INDEX idx_matches_away_team_sort_desc ON matches (
            COALESCE(away_team, '') COLLATE EXOR_TR_V2 DESC,
            id ASC
        );
        CREATE INDEX idx_matches_score_norm_date_asc ON matches (
            score_norm,
            CASE WHEN trim(COALESCE(match_date, '')) GLOB '[0-9]*' THEN 1 ELSE 0 END ASC,
            CASE WHEN trim(COALESCE(match_date, '')) GLOB '[0-9]*' THEN CAST(match_date AS REAL) ELSE NULL END ASC,
            id ASC
        );
        CREATE INDEX idx_matches_score_norm_date_desc ON matches (
            score_norm,
            CASE WHEN trim(COALESCE(match_date, '')) GLOB '[0-9]*' THEN 1 ELSE 0 END DESC,
            CASE WHEN trim(COALESCE(match_date, '')) GLOB '[0-9]*' THEN CAST(match_date AS REAL) ELSE NULL END DESC,
            id ASC
        );
        CREATE INDEX idx_matches_ht_score_norm_date_asc ON matches (
            ht_score_norm,
            CASE WHEN trim(COALESCE(match_date, '')) GLOB '[0-9]*' THEN 1 ELSE 0 END ASC,
            CASE WHEN trim(COALESCE(match_date, '')) GLOB '[0-9]*' THEN CAST(match_date AS REAL) ELSE NULL END ASC,
            id ASC
        );
        CREATE INDEX idx_matches_ht_score_norm_date_desc ON matches (
            ht_score_norm,
            CASE WHEN trim(COALESCE(match_date, '')) GLOB '[0-9]*' THEN 1 ELSE 0 END DESC,
            CASE WHEN trim(COALESCE(match_date, '')) GLOB '[0-9]*' THEN CAST(match_date AS REAL) ELSE NULL END DESC,
            id ASC
        );
        CREATE INDEX idx_matches_teams ON matches(home_team, away_team);
        CREATE INDEX idx_matches_away_team ON matches(away_team);
        CREATE INDEX idx_matches_league ON matches(league);
        PRAGMA optimize;
        PRAGMA wal_checkpoint(TRUNCATE);
        ",
    )?;

    Ok(ImportStats {
        csv: csv_stats,
        imported_matches,
        normalized_odds: NormalizeStats::default(),
        database_path: database_path.display().to_string(),
    })
}

fn remove_import_artifacts(database_path: &Path) {
    let _ = std::fs::remove_file(database_path);

    for suffix in ["-wal", "-shm"] {
        let mut sidecar = database_path.as_os_str().to_os_string();
        sidecar.push(suffix);
        let _ = std::fs::remove_file(PathBuf::from(sidecar));
    }
}

// Import to a temporary database and publish it only after success.
pub fn import_csv<R: BufRead>(
    reader: R,
    database_path: &Path,
    batch_size: usize,
) -> Result<ImportStats, Box<dyn Error>> {
    import_csv_with_source(reader, database_path, batch_size, None)
}

pub fn import_csv_with_source<R: BufRead>(
    reader: R,
    database_path: &Path,
    batch_size: usize,
    source_filename: Option<&str>,
) -> Result<ImportStats, Box<dyn Error>> {
    import_csv_with_source_internal(reader, database_path, batch_size, source_filename, false)
}

pub fn import_csv_with_normalized_odds<R: BufRead>(
    reader: R,
    database_path: &Path,
    batch_size: usize,
    source_filename: Option<&str>,
) -> Result<ImportStats, Box<dyn Error>> {
    import_csv_with_source_internal(reader, database_path, batch_size, source_filename, true)
}

fn import_csv_with_source_internal<R: BufRead>(
    reader: R,
    database_path: &Path,
    batch_size: usize,
    source_filename: Option<&str>,
    normalize_odds: bool,
) -> Result<ImportStats, Box<dyn Error>> {
    import_csv_with_source_internal_delimiter(
        reader,
        database_path,
        batch_size,
        source_filename,
        normalize_odds,
        b',',
    )
}

pub fn import_csv_with_semicolon_normalized_odds<R: BufRead>(
    reader: R,
    database_path: &Path,
    batch_size: usize,
    source_filename: Option<&str>,
) -> Result<ImportStats, Box<dyn Error>> {
    import_csv_with_source_internal_delimiter(
        reader,
        database_path,
        batch_size,
        source_filename,
        true,
        b';',
    )
}

fn import_csv_with_source_internal_delimiter<R: BufRead>(
    reader: R,
    database_path: &Path,
    batch_size: usize,
    source_filename: Option<&str>,
    normalize_odds: bool,
    delimiter: u8,
) -> Result<ImportStats, Box<dyn Error>> {
    if database_path.exists() {
        return Err(format!(
            "Database already exists; not overwritten: {}",
            database_path.display()
        )
        .into());
    }

    let mut temporary_name = database_path.as_os_str().to_os_string();
    temporary_name.push(".importing");
    let temporary_path = PathBuf::from(temporary_name);

    if temporary_path.exists() {
        return Err(format!(
            "Temporary database already exists; inspect it before retrying: {}",
            temporary_path.display()
        )
        .into());
    }

    let result = import_csv_inner(
        reader,
        &temporary_path,
        batch_size,
        source_filename,
        delimiter,
        delimiter == b';',
    );
    let result = if normalize_odds {
        result.and_then(|mut stats| {
            let mut connection = Connection::open(&temporary_path)?;
            stats.normalized_odds = normalize_odds_values(&mut connection)?;
            connection.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
            drop(connection);
            Ok(stats)
        })
    } else {
        result
    };

    match result {
        Ok(mut stats) => match std::fs::hard_link(&temporary_path, database_path) {
            Ok(()) => {
                // A hard link publishes the completed file atomically and fails if the
                // destination already exists; unlike rename, it cannot overwrite a
                // database created by another process after the initial existence check.
                remove_import_artifacts(&temporary_path);
                stats.database_path = database_path.display().to_string();
                Ok(stats)
            }
            Err(error) => {
                remove_import_artifacts(&temporary_path);
                Err(error.into())
            }
        },
        Err(error) => {
            remove_import_artifacts(&temporary_path);
            Err(error)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{
        import_csv, import_csv_with_normalized_odds, import_csv_with_semicolon_normalized_odds,
        metadata_indices, normalize_odds_values, remove_import_artifacts, SQLITE_SCHEMA_VERSION,
    };
    use rusqlite::{params, Connection};
    use std::io::{BufReader, Cursor, Read, Write};
    use std::path::{Path, PathBuf};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_path(label: &str) -> PathBuf {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();

        std::env::temp_dir().join(format!("exor-{label}-{}-{nonce}.db", std::process::id()))
    }

    fn sidecar_path(path: &Path, suffix: &str) -> PathBuf {
        let mut name = path.as_os_str().to_os_string();
        name.push(suffix);
        PathBuf::from(name)
    }

    struct DestinationRaceReader {
        source: Cursor<Vec<u8>>,
        destination: PathBuf,
        created: bool,
    }

    impl Read for DestinationRaceReader {
        fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
            if !self.created {
                let mut file = std::fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&self.destination)?;
                file.write_all(b"preserve-existing-database")?;
                self.created = true;
            }

            self.source.read(buffer)
        }
    }

    fn normalization_connection() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "
            CREATE TABLE matches (
                id INTEGER PRIMARY KEY,
                match_date TEXT,
                match_time TEXT,
                league TEXT,
                home_team TEXT,
                away_team TEXT,
                match_name TEXT,
                ht_score TEXT,
                score TEXT,
                match_status TEXT,
                external_match_id TEXT,
                iddaa_code TEXT,
                source_url TEXT,
                archive_status TEXT
            );
            INSERT INTO matches VALUES
                (1, '2025-01-01', '12:00', 'Lig A', 'Ev A', 'Dep A', 'Ev A - Dep A', '1-0', '2-0', 'FT', 'ext-1', 'code-1', 'https://source/1', 'complete'),
                (2, '2025-01-02', '13:00', 'Lig A', 'Ev B', 'Dep B', 'Ev B - Dep B', '0-0', '1-1', 'FT', 'ext-2', 'code-2', 'https://source/2', 'complete'),
                (3, '2025-01-03', '14:00', 'Lig B', 'Ev C', 'Dep C', 'Ev C - Dep C', '0-1', '0-2', 'FT', 'ext-3', 'code-3', 'https://source/3', 'complete');

            CREATE TABLE market_columns (
                ordinal INTEGER PRIMARY KEY,
                source_ordinal INTEGER NOT NULL,
                name TEXT NOT NULL
            );
            INSERT INTO market_columns VALUES
                (0, 1, 'MS1'), (1, 2, 'MSX'), (2, 3, 'MS2');

            CREATE TABLE match_odds (
                match_id INTEGER PRIMARY KEY,
                c000 TEXT,
                c001 TEXT,
                c002 TEXT
            );
            INSERT INTO match_odds VALUES
                (1, '1.85', '2,10', '-'),
                (2, '', '0', '3.50'),
                (3, 'NaN', '1.2.3', '4.00');
            ",
        )
        .unwrap();
        conn
    }

    #[test]
    fn normalizes_valid_odds_and_builds_query_indexes() {
        let mut conn = normalization_connection();

        let stats = normalize_odds_values(&mut conn).unwrap();

        assert_eq!(stats.processed_matches, 3);
        assert_eq!(stats.source_market_columns, 3);
        assert_eq!(stats.normalized_market_columns, 3);
        assert_eq!(stats.inserted_odds, 4);

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM odds_values", [], |row| row.get(0))
            .unwrap();
        let decimal_comma: f64 = conn
            .query_row(
                "SELECT value FROM odds_values WHERE match_id = 1 AND ordinal = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let index_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master
             WHERE type = 'index' AND name IN (
                'idx_odds_values_lookup', 'idx_odds_values_match'
             )",
                [],
                |row| row.get(0),
            )
            .unwrap();

        assert_eq!(count, 4);
        assert!((decimal_comma - 2.10).abs() < f64::EPSILON);
        assert_eq!(index_count, 2);

        let query_result = crate::query::query_matches(
            &conn,
            &crate::query::MatchFilter {
                odds: Some(crate::query::OddsFilter {
                    ordinal: 0,
                    min: Some(1.5),
                    max: Some(2.0),
                }),
                ..Default::default()
            },
            crate::query::SortField::Date,
            crate::query::SortDirection::Asc,
            10,
            0,
        )
        .unwrap();

        assert_eq!(query_result.total, 1);
        assert_eq!(query_result.matches[0].id, 1);
        assert!(normalize_odds_values(&mut conn).is_err());
    }

    #[test]
    fn failed_normalization_rolls_back_created_table() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE market_columns (
                ordinal INTEGER PRIMARY KEY,
                source_ordinal INTEGER NOT NULL,
                name TEXT NOT NULL
            );
            INSERT INTO market_columns VALUES (0, 1, 'MS1');",
        )
        .unwrap();

        assert!(normalize_odds_values(&mut conn).is_err());

        let table_exists: bool = conn
            .query_row(
                "SELECT EXISTS(
                SELECT 1 FROM sqlite_master
                WHERE type = 'table' AND name = 'odds_values'
            )",
                [],
                |row| row.get(0),
            )
            .unwrap();

        assert!(!table_exists);
    }

    #[test]
    fn metadata_indices_supports_bom_and_turkish_headers() {
        let headers = vec![
            "\u{feff}Tarih".to_string(),
            "Saat".to_string(),
            "Lig/Sezon".to_string(),
            "Ev Sahibi".to_string(),
            "Deplasman".to_string(),
            "Ma\u{00e7}".to_string(),
            "\u{0130}Y Skor".to_string(),
            "Skor".to_string(),
            "Ma\u{00e7} Durumu".to_string(),
            "Ma\u{00e7} ID".to_string(),
            "\u{0130}ddaa Kodu".to_string(),
            "Kaynak URL".to_string(),
            "Ar\u{015f}iv Sayfa Durumu".to_string(),
        ];

        assert_eq!(
            metadata_indices(&headers),
            (0..13).map(Some).collect::<Vec<_>>()
        );
    }

    #[test]
    fn import_preserves_all_source_columns_including_excluded_metadata_and_tail_columns() {
        let path = unique_temp_path("import-all-source-columns");
        let mut headers = vec!["Tarih".to_string(), "Maç Sonucu | 1".to_string()];
        headers.extend((2..394).map(|index| format!("Ek Kolon {index}")));

        let mut values = vec!["2025-01-01".to_string(), "1.85".to_string()];
        values.extend((2..394).map(|index| format!("deger-{index}")));

        let csv = format!("{}\n{}\n", headers.join(","), values.join(","));
        let stats = import_csv(Cursor::new(csv.as_bytes()), &path, 1).unwrap();
        assert_eq!(stats.imported_matches, 1);

        let conn = Connection::open(&path).unwrap();
        let source_column_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM source_columns", [], |row| row.get(0))
            .unwrap();
        let last_header: String = conn
            .query_row(
                "SELECT name FROM source_columns WHERE source_ordinal = 393",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let last_value: String = conn
            .query_row(
                "SELECT c393 FROM match_source_values WHERE match_id = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let first_metadata_value: String = conn
            .query_row(
                "SELECT c000 FROM match_source_values WHERE match_id = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();

        assert_eq!(source_column_count, 394);
        assert_eq!(last_header, "Ek Kolon 393");
        assert_eq!(last_value, "deger-393");
        assert_eq!(first_metadata_value, "2025-01-01");

        drop(conn);
        remove_import_artifacts(&path);
    }

    #[test]
    fn semicolon_import_preserves_254_bom_turkish_columns_and_normalizes_decimal_comma() {
        let path = unique_temp_path("semicolon-254-source");
        let mut headers = vec![
            "Tarih",
            "Saat",
            "Lig",
            "Ev Sahibi",
            "Deplasman",
            "1y Skor",
            "2y Skor",
            "Ms Skor",
            "1y EvGol",
            "1y DepGol",
            "2y EvGol",
            "2y DepGol",
            "Ms EvGol",
            "Ms DepGol",
        ]
        .into_iter()
        .map(str::to_string)
        .collect::<Vec<_>>();
        headers.extend((0..240).map(|index| format!("Pazar {index}")));
        assert_eq!(headers.len(), 254);

        let mut first = vec![String::new(); 254];
        first[0] = "2025-01-01".into();
        first[1] = "12:30".into();
        first[2] = "Türkiye Lig".into();
        first[3] = "Ev Sahibi FC".into();
        first[4] = "Deplasman FC".into();
        first[5] = "1-0".into();
        first[6] = "2-1".into();
        first[7] = "3-1".into();
        first[8] = "1".into();
        first[9] = "0".into();
        first[10] = "1".into();
        first[11] = "1".into();
        first[12] = "1".into();
        first[13] = "0".into();
        first[14] = "2,70".into();
        first[15] = "1,85".into();
        first[253] = "tail-preserved".into();

        let mut second = vec![String::new(); 254];
        second[0] = "2025-01-02".into();
        second[1] = "15:00".into();
        second[2] = "Türkiye Lig".into();
        second[3] = "Başka Ev".into();
        second[4] = "Başka Dep".into();
        second[5] = "0-0".into();
        second[6] = "0-1".into();
        second[7] = "1-1".into();

        let csv = format!(
            "\u{feff}{}\n{}\nmalformed;row\n{}\n",
            headers.join(";"),
            first.join(";"),
            second.join(";")
        );
        let stats = import_csv_with_semicolon_normalized_odds(
            Cursor::new(csv.as_bytes()),
            &path,
            1,
            Some("DATA.csv"),
        )
        .unwrap();

        assert_eq!(stats.csv.total_rows, 3);
        assert_eq!(stats.csv.valid_rows, 2);
        assert_eq!(stats.csv.football_rows, 2);
        assert_eq!(stats.csv.retained_columns, 240);
        assert_eq!(stats.imported_matches, 2);
        assert_eq!(stats.normalized_odds.source_market_columns, 240);
        assert_eq!(stats.normalized_odds.normalized_market_columns, 240);
        assert_eq!(stats.normalized_odds.inserted_odds, 2);

        let connection = Connection::open(&path).unwrap();
        let source_column_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM source_columns", [], |row| row.get(0))
            .unwrap();
        let match_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM matches", [], |row| row.get(0))
            .unwrap();
        let raw_half_time: String = connection
            .query_row(
                "SELECT c005 FROM match_source_values WHERE match_id = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let raw_second_period: String = connection
            .query_row(
                "SELECT c006 FROM match_source_values WHERE match_id = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let raw_full_time: String = connection
            .query_row(
                "SELECT c007 FROM match_source_values WHERE match_id = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let raw_decimal_comma: String = connection
            .query_row(
                "SELECT c014 FROM match_source_values WHERE match_id = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let tail_value: String = connection
            .query_row(
                "SELECT c253 FROM match_source_values WHERE match_id = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let normalized_decimal_comma: f64 = connection
            .query_row(
                "SELECT value FROM odds_values WHERE match_id = 1 AND ordinal = 0",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let blank_odds_row: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM matches m
                 JOIN odds_values o ON o.match_id = m.id
                 WHERE m.source_row_ordinal = 4",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let score_storage_type: String = connection
            .query_row(
                "SELECT typeof(c005) FROM match_source_values WHERE match_id = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();

        assert_eq!(source_column_count, 254);
        assert_eq!(match_count, 2);
        assert_eq!(raw_half_time, "1-0");
        assert_eq!(raw_second_period, "2-1");
        assert_eq!(raw_full_time, "3-1");
        assert_eq!(raw_decimal_comma, "2,70");
        assert_eq!(tail_value, "tail-preserved");
        assert!((normalized_decimal_comma - 2.70).abs() < f64::EPSILON);
        assert_eq!(blank_odds_row, 0);
        assert_eq!(score_storage_type, "text");

        drop(connection);
        remove_import_artifacts(&path);
    }

    #[test]
    fn imported_csv_can_be_normalized_and_queried() {
        let path = unique_temp_path("import-normalize-query");
        let csv = concat!(
            "Tarih,Maç Sonucu | 1,Karşılıklı Gol | Var\n",
            "2025-01-01,1.85,1.70\n",
            "2025-01-02,2.50,2.10\n"
        );

        let import_stats = import_csv(Cursor::new(csv.as_bytes()), &path, 1).unwrap();
        assert_eq!(import_stats.imported_matches, 2);

        let mut conn = Connection::open(&path).unwrap();
        let normalize_stats = normalize_odds_values(&mut conn).unwrap();
        assert_eq!(normalize_stats.processed_matches, 2);
        assert_eq!(normalize_stats.inserted_odds, 4);

        let query_result = crate::query::query_matches(
            &conn,
            &crate::query::MatchFilter {
                odds: Some(crate::query::OddsFilter {
                    ordinal: 0,
                    min: Some(1.8),
                    max: Some(1.9),
                }),
                ..Default::default()
            },
            crate::query::SortField::Date,
            crate::query::SortDirection::Asc,
            10,
            0,
        )
        .unwrap();

        assert_eq!(query_result.total, 1);
        assert_eq!(query_result.matches[0].id, 1);
        assert_eq!(query_result.matches[0].date, "2025-01-01");

        drop(conn);
        remove_import_artifacts(&path);
    }

    #[test]
    fn normalized_import_publishes_odds_values_before_success() {
        let path = unique_temp_path("normalized-import-success");
        let csv = concat!(
            "Tarih,Maç Sonucu | 1,Karşılıklı Gol | Var\n",
            "2025-01-01,1.85,1.70\n",
            "2025-01-02,2.50,2.10\n"
        );

        let stats = import_csv_with_normalized_odds(
            Cursor::new(csv.as_bytes()),
            &path,
            1,
            Some("fixture.csv"),
        )
        .unwrap();

        assert_eq!(stats.imported_matches, 2);
        assert_eq!(stats.normalized_odds.processed_matches, 2);
        assert_eq!(stats.normalized_odds.inserted_odds, 4);

        let connection = Connection::open(&path).unwrap();
        let odds_count: i64 = connection
            .query_row("SELECT COUNT(*) FROM odds_values", [], |row| row.get(0))
            .unwrap();
        assert_eq!(odds_count, 4);

        drop(connection);
        remove_import_artifacts(&path);
    }

    #[test]
    fn import_publishes_complete_database_after_success() {
        let path = unique_temp_path("import-success");
        let csv = "Tarih,Maç Sonucu | 1\n2025-01-01,1.85\n";

        let stats = import_csv(Cursor::new(csv.as_bytes()), &path, 1).unwrap();

        assert_eq!(stats.imported_matches, 1);
        assert!(path.is_file());

        let conn = Connection::open(&path).unwrap();
        let matches: i64 = conn
            .query_row("SELECT COUNT(*) FROM matches", [], |row| row.get(0))
            .unwrap();
        let odds: String = conn
            .query_row(
                "SELECT c000 FROM match_odds WHERE match_id = 1",
                [],
                |row| row.get(0),
            )
            .unwrap();

        assert_eq!(matches, 1);
        assert_eq!(odds, "1.85");

        let normalized_date_index: bool = conn
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM sqlite_master
                    WHERE type = 'index' AND name = 'idx_matches_date_key'
                )",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert!(normalized_date_index);

        let away_team_index: bool = conn
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM sqlite_master
                    WHERE type = 'index' AND name = 'idx_matches_away_team'
                )",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert!(away_team_index);

        let metadata_fts_index: bool = conn
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM sqlite_master
                    WHERE type = 'table' AND name = 'matches_metadata_fts'
                )",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert!(metadata_fts_index);

        let indexed_date_matches: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM matches_metadata_fts
                 WHERE match_date MATCH '\"2025-01-01\"'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(indexed_date_matches, 1);

        drop(conn);
        remove_import_artifacts(&path);
    }

    #[test]
    fn fingerprinting_reader_matches_fnv1a64_reference_vector() {
        let mut reader = super::FingerprintingReader::new(Cursor::new(b"hello"));
        let mut consumed = Vec::new();
        reader.read_to_end(&mut consumed).unwrap();

        assert_eq!(consumed, b"hello");
        assert_eq!(reader.fingerprint(), 0xa430d84680aabd0b);
        assert_eq!(reader.bytes_read(), 5);
    }

    #[test]
    fn import_persists_schema_metadata_fingerprint_and_source_ordinals() {
        let path = unique_temp_path("import-metadata");
        let csv = concat!(
            "Tarih,Ev Sahibi,Maç Sonucu | 1\n",
            "2025-01-01,Ev A,1.85\n",
            "malformed-row\n",
            "2025-01-02,Ev B,2.10\n"
        );

        let stats = import_csv(Cursor::new(csv.as_bytes()), &path, 1).unwrap();
        let conn = Connection::open(&path).unwrap();

        let schema_version: String = conn
            .query_row(
                "SELECT value FROM engine_metadata WHERE key = 'schema_version'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let algorithm: String = conn
            .query_row(
                "SELECT value FROM engine_metadata WHERE key = 'source_fingerprint_algorithm'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let fingerprint: String = conn
            .query_row(
                "SELECT value FROM engine_metadata WHERE key = 'source_fingerprint'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let source_bytes: String = conn
            .query_row(
                "SELECT value FROM engine_metadata WHERE key = 'source_size_bytes'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let ordinals = {
            let mut statement = conn
                .prepare("SELECT source_row_ordinal FROM matches ORDER BY id")
                .unwrap();
            statement
                .query_map([], |row| row.get::<_, i64>(0))
                .unwrap()
                .collect::<rusqlite::Result<Vec<_>>>()
                .unwrap()
        };

        assert_eq!(schema_version, SQLITE_SCHEMA_VERSION);
        assert_eq!(algorithm, "fnv1a64-v1");
        assert_eq!(fingerprint.len(), 16);
        assert!(u64::from_str_radix(&fingerprint, 16).is_ok());
        assert_eq!(source_bytes, csv.len().to_string());
        assert_eq!(ordinals, vec![2, 4]);
        assert_eq!(stats.imported_matches, 2);

        drop(conn);
        remove_import_artifacts(&path);
    }

    #[test]
    fn import_refuses_to_overwrite_existing_database() {
        let path = unique_temp_path("import-existing");
        std::fs::write(&path, b"keep-this-file").unwrap();

        let csv = "Tarih,Maç Sonucu | 1\n2025-01-01,1.85\n";
        let result = import_csv(Cursor::new(csv.as_bytes()), &path, 1);

        assert!(result.is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"keep-this-file");

        remove_import_artifacts(&path);
    }

    #[test]
    fn failed_import_removes_temporary_database_and_sidecars() {
        let path = unique_temp_path("import-failure");
        let csv = concat!(
            "Tarih,Maç Sonucu | 1\n",
            "2025-01-01,1.85\n",
            "2025-01-02,\"kapanmayan alan"
        );

        let result = import_csv(Cursor::new(csv.as_bytes()), &path, 1);
        let temporary_path = sidecar_path(&path, ".importing");

        assert!(result.is_err());
        assert!(!path.exists());
        assert!(!temporary_path.exists());
        assert!(!sidecar_path(&temporary_path, "-wal").exists());
        assert!(!sidecar_path(&temporary_path, "-shm").exists());
    }

    #[test]
    fn cleanup_removes_database_and_sqlite_sidecars() {
        let path = unique_temp_path("cleanup");
        let wal = sidecar_path(&path, "-wal");
        let shm = sidecar_path(&path, "-shm");

        std::fs::write(&path, b"db").unwrap();
        std::fs::write(&wal, b"wal").unwrap();
        std::fs::write(&shm, b"shm").unwrap();

        remove_import_artifacts(&path);

        assert!(!path.exists());
        assert!(!wal.exists());
        assert!(!shm.exists());
    }

    #[test]
    fn normalization_rejects_gapped_market_ordinals_without_creating_table() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE market_columns (
                ordinal INTEGER PRIMARY KEY,
                source_ordinal INTEGER NOT NULL,
                name TEXT NOT NULL
            );
            INSERT INTO market_columns VALUES
                (0, 1, 'MS1'),
                (2, 3, 'MS2');",
        )
        .unwrap();

        assert!(normalize_odds_values(&mut conn).is_err());

        let table_exists: bool = conn
            .query_row(
                "SELECT EXISTS(
                    SELECT 1 FROM sqlite_master
                    WHERE type = 'table' AND name = 'odds_values'
                )",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert!(!table_exists);
    }

    #[test]
    fn normalization_caps_market_columns_at_256() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE matches (id INTEGER PRIMARY KEY);
             INSERT INTO matches (id) VALUES (1);
             CREATE TABLE market_columns (
                 ordinal INTEGER PRIMARY KEY,
                 source_ordinal INTEGER NOT NULL,
                 name TEXT NOT NULL
             );",
        )
        .unwrap();

        let mut columns = Vec::with_capacity(257);
        for ordinal in 0..257 {
            conn.execute(
                "INSERT INTO market_columns (ordinal, source_ordinal, name)
                 VALUES (?1, ?2, ?3)",
                params![ordinal as i64, ordinal as i64, format!("Market {ordinal}")],
            )
            .unwrap();
            columns.push(format!("c{ordinal:03} TEXT"));
        }

        let create_odds = format!(
            "CREATE TABLE match_odds (
                match_id INTEGER PRIMARY KEY REFERENCES matches(id),
                {}
            )",
            columns.join(", ")
        );
        conn.execute_batch(&create_odds).unwrap();

        let column_names = (0..257)
            .map(|ordinal| format!("c{ordinal:03}"))
            .collect::<Vec<_>>()
            .join(", ");
        let values = vec!["'1.50'"; 257].join(", ");
        conn.execute_batch(&format!(
            "INSERT INTO match_odds (match_id, {column_names})
             VALUES (1, {values})"
        ))
        .unwrap();

        let stats = normalize_odds_values(&mut conn).unwrap();
        assert_eq!(stats.source_market_columns, 257);
        assert_eq!(stats.normalized_market_columns, 256);
        assert_eq!(stats.inserted_odds, 256);

        let highest_ordinal: i64 = conn
            .query_row("SELECT MAX(ordinal) FROM odds_values", [], |row| row.get(0))
            .unwrap();
        assert_eq!(highest_ordinal, 255);

        let beyond_limit: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM odds_values WHERE ordinal = 256",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(beyond_limit, 0);
    }

    #[test]
    fn odds_parser_handles_decimal_comma_and_rejects_invalid_values() {
        assert_eq!(super::parse_odds(Some("1,85".to_string())), Some(1.85));
        assert_eq!(super::parse_odds(Some(" 2.10 ".to_string())), Some(2.10));

        for invalid in ["", "-", "0", "-1.5", "NaN", "inf", "1.2.3", "1e2"] {
            assert_eq!(
                super::parse_odds(Some(invalid.to_string())),
                None,
                "{invalid}"
            );
        }
        assert_eq!(super::parse_odds(None), None);
    }

    #[test]
    fn import_does_not_overwrite_destination_created_during_import() {
        let path = unique_temp_path("import-publication-race");
        let csv = "Tarih,Maç Sonucu | 1\n2025-01-01,1.85\n"
            .as_bytes()
            .to_vec();
        let reader = DestinationRaceReader {
            source: Cursor::new(csv.to_vec()),
            destination: path.clone(),
            created: false,
        };

        let result = import_csv(BufReader::new(reader), &path, 1);

        assert!(result.is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"preserve-existing-database");

        let temporary_path = sidecar_path(&path, ".importing");
        assert!(!temporary_path.exists());
        assert!(!sidecar_path(&temporary_path, "-wal").exists());
        assert!(!sidecar_path(&temporary_path, "-shm").exists());

        remove_import_artifacts(&path);
    }
}
