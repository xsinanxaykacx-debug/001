use rusqlite::{Connection, OpenFlags};
use std::error::Error;
use std::path::PathBuf;

fn main() -> Result<(), Box<dyn Error>> {
    let database_path = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .ok_or("Kullanim: exor-date-index-install <mevcut-veritabani-yolu>")?;

    if !database_path.is_file() {
        return Err(format!(
            "Mevcut veritabani dosyasi bulunamadi: {}",
            database_path.display()
        )
        .into());
    }

    // READ_WRITE without CREATE: a typo must never create a new database.
    let mut conn = Connection::open_with_flags(&database_path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;

    let matches_exists: bool = conn.query_row(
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

    let tx = conn.transaction()?;
    tx.execute_batch(
        "CREATE INDEX IF NOT EXISTS idx_matches_date_key
         ON matches (
            CASE
                WHEN match_date GLOB '????-??-??' THEN match_date
                WHEN match_date GLOB '??/??/????'
                THEN substr(match_date, 7, 4) || '-' ||
                     substr(match_date, 4, 2) || '-' ||
                     substr(match_date, 1, 2)
                ELSE NULL
            END
         );",
    )?;
    tx.commit()?;

    println!("Tarih indeksi eklendi: {}", database_path.display());

    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
    println!("Integrity: {integrity}");

    Ok(())
}
