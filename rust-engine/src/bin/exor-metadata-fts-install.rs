use exor_engine::query::register_query_functions;
use rusqlite::{Connection, OpenFlags};
use std::error::Error;
use std::path::PathBuf;

fn main() -> Result<(), Box<dyn Error>> {
    let database_path = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .ok_or("Kullanim: exor-metadata-fts-install <mevcut-veritabani-yolu>")?;

    if !database_path.is_file() {
        return Err(format!(
            "Mevcut veritabani dosyasi bulunamadi: {}",
            database_path.display()
        )
        .into());
    }

    let mut connection =
        Connection::open_with_flags(&database_path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;

    let matches_exists: bool = connection.query_row(
        "SELECT EXISTS(
            SELECT 1 FROM sqlite_master
            WHERE type = 'table' AND name = 'matches'
        )",
        [],
        |row| row.get(0),
    )?;
    if !matches_exists {
        return Err("Veritabaninda matches tablosu bulunamadi.".into());
    }

    register_query_functions(&connection)?;
    let transaction = connection.transaction()?;
    transaction.execute_batch(
        "DROP TABLE IF EXISTS matches_metadata_fts;
         CREATE VIRTUAL TABLE matches_metadata_fts USING fts5(
            match_date, match_time, league, home_team, away_team, match_name,
            ht_score, score, match_status, external_match_id, iddaa_code,
            source_url, archive_status, source_label,
            content='',
            tokenize='trigram case_sensitive 1'
         );",
    )?;
    let source_label_ordinal: Option<i64> = transaction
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
    transaction.execute(&metadata_fts_sql, [])?;
    transaction.commit()?;

    connection.execute_batch("PRAGMA optimize;")?;
    let indexed_rows: i64 = connection.query_row(
        "SELECT COUNT(*) FROM matches_metadata_fts",
        [],
        |row| row.get(0),
    )?;
    println!(
        "Metadata FTS indeksi hazir: {} satir, {}",
        indexed_rows,
        database_path.display()
    );

    let integrity: String =
        connection.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
    println!("Integrity: {integrity}");
    Ok(())
}
