use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn main() -> Result<(), Box<dyn Error>> {
    let path = r"..\dist\exor-normalized-candidate.db";

    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    println!("========== SQLITE B?T?NL?K ==========");

    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;

    println!("Integrity: {}", integrity);

    let matches: i64 = conn.query_row("SELECT COUNT(*) FROM matches", [], |r| r.get(0))?;

    let odds: i64 = conn.query_row("SELECT COUNT(*) FROM match_odds", [], |r| r.get(0))?;

    let normalized: i64 = conn.query_row("SELECT COUNT(*) FROM odds_values", [], |r| r.get(0))?;

    let columns: i64 = conn.query_row("SELECT COUNT(*) FROM market_columns", [], |r| r.get(0))?;

    let ordinals: i64 =
        conn.query_row("SELECT COUNT(DISTINCT ordinal) FROM odds_values", [], |r| {
            r.get(0)
        })?;

    let min_ordinal: i64 =
        conn.query_row("SELECT MIN(ordinal) FROM odds_values", [], |r| r.get(0))?;

    let max_ordinal: i64 =
        conn.query_row("SELECT MAX(ordinal) FROM odds_values", [], |r| r.get(0))?;

    let invalid: i64 = conn.query_row(
        "SELECT COUNT(*) FROM odds_values
             WHERE ordinal < 0 OR ordinal > 255
                OR value <= 0",
        [],
        |r| r.get(0),
    )?;

    let page_count: i64 = conn.query_row("PRAGMA page_count", [], |r| r.get(0))?;

    let page_size: i64 = conn.query_row("PRAGMA page_size", [], |r| r.get(0))?;

    println!("Ma?: {}", matches);
    println!("Kaynak oran satiri: {}", odds);
    println!("Normalize oran kaydi: {}", normalized);
    println!("Market sutunu: {}", columns);
    println!("Normalize ordinal sayisi: {}", ordinals);
    println!("Ordinal araligi: {} - {}", min_ordinal, max_ordinal);
    println!("Gecersiz normalize kayit: {}", invalid);
    println!("SQLite sayfa sayisi: {}", page_count);
    println!("SQLite sayfa boyutu: {}", page_size);
    println!(
        "Hesaplanan DB boyutu: {:.2} MB",
        (page_count * page_size) as f64 / 1024.0 / 1024.0
    );

    let ok = integrity == "ok"
        && matches == 227563
        && odds == 227563
        && normalized == 16800391
        && columns == 326
        && ordinals == 254
        && min_ordinal == 0
        && max_ordinal == 255
        && invalid == 0;

    println!("\n========== SONUC ==========");
    println!(
        "{}",
        if ok {
            "FINAL AUDIT BASARILI"
        } else {
            "FINAL AUDIT HATALI"
        }
    );

    if !ok {
        return Err("Aday veritabani son denetimden gecemedi.".into());
    }

    Ok(())
}
