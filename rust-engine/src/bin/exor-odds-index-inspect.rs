use rusqlite::Connection;
use std::error::Error;

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open(r"..\dist\exor-odds-index-test.db")?;

    println!("========== INDEKS TANIMI ==========");

    let mut stmt = conn.prepare(
        "
        SELECT name, sql
        FROM sqlite_master
        WHERE type = 'index'
          AND name LIKE 'idx_odds_%'
        ORDER BY name
    ",
    )?;

    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;

    for row in rows {
        let (name, sql) = row?;
        println!("\n{name}\n{sql}");
    }

    println!("\n========== VERITABANI BOYUTU ==========");

    let page_count: i64 = conn.query_row("PRAGMA page_count", [], |r| r.get(0))?;

    let page_size: i64 = conn.query_row("PRAGMA page_size", [], |r| r.get(0))?;

    println!("Sayfa sayisi: {page_count}");
    println!("Sayfa boyutu: {page_size}");
    println!(
        "Toplam MB: {:.2}",
        page_count as f64 * page_size as f64 / 1024.0 / 1024.0
    );

    Ok(())
}
