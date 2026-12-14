use exor_engine::sqlite::normalize_odds_values;
use rusqlite::{Connection, OpenFlags};
use std::error::Error;
use std::path::PathBuf;

fn main() -> Result<(), Box<dyn Error>> {
    let database_path = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .ok_or("Kullanim: exor-normalize <mevcut-aday-veritabani-yolu>")?;

    if !database_path.is_file() {
        return Err(format!(
            "Mevcut veritabani dosyasi bulunamadi: {}",
            database_path.display()
        )
        .into());
    }

    // READ_WRITE without CREATE: this command never creates a database by mistake.
    let mut conn = Connection::open_with_flags(&database_path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;

    let stats = normalize_odds_values(&mut conn)?;

    println!("Islenen mac: {}", stats.processed_matches);
    println!("Kaynak market sutunu: {}", stats.source_market_columns);
    println!(
        "Normalize edilen market sutunu: {}",
        stats.normalized_market_columns
    );
    println!("Aktarilan gecerli oran: {}", stats.inserted_odds);

    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;

    println!("SQLite integrity: {integrity}");

    if integrity != "ok" {
        return Err("SQLite integrity_check basarisiz.".into());
    }

    println!("NORMALIZASYON TAMAMLANDI");
    Ok(())
}
