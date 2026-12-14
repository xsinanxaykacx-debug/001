use rusqlite::{params, Connection};
use std::error::Error;
use std::time::Instant;

fn parse_odds(raw: Option<String>) -> Option<f64> {
    let text = raw?;
    let text = text.trim();

    if text.is_empty() || text == "-" {
        return None;
    }

    let normalized = text.replace(',', ".");

    if normalized.is_empty()
        || normalized == "."
        || normalized.matches('.').count() > 1
        || !normalized.chars().all(|c| c.is_ascii_digit() || c == '.')
    {
        return None;
    }

    let value: f64 = normalized.parse().ok()?;

    if value.is_finite() && value > 0.0 {
        Some(value)
    } else {
        None
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut conn = Connection::open(r"..\dist\exor-normalized-candidate.db")?;

    println!("========== 256 PIYASA AKTARIMI ==========");

    conn.execute_batch(
        "
        CREATE TABLE odds_values (
            match_id INTEGER NOT NULL,
            ordinal INTEGER NOT NULL,
            value REAL NOT NULL,
            PRIMARY KEY (match_id, ordinal)
        );
    ",
    )?;

    let select_columns = (0..256)
        .map(|i| format!("c{i:03}"))
        .collect::<Vec<_>>()
        .join(", ");

    let select_sql = format!(
        "SELECT match_id, {select_columns}
         FROM match_odds
         ORDER BY match_id"
    );

    let start = Instant::now();
    let tx = conn.transaction()?;

    let mut inserted: u64 = 0;
    let mut matches: u64 = 0;

    {
        let mut source = tx.prepare(&select_sql)?;
        let mut rows = source.query([])?;

        let mut insert = tx.prepare(
            "INSERT INTO odds_values (match_id, ordinal, value)
             VALUES (?1, ?2, ?3)",
        )?;

        while let Some(row) = rows.next()? {
            let match_id: i64 = row.get(0)?;
            matches += 1;

            for ordinal in 0..256usize {
                let raw: Option<String> = row.get(ordinal + 1)?;

                if let Some(value) = parse_odds(raw) {
                    insert.execute(params![match_id, ordinal as i64, value])?;

                    inserted += 1;
                }
            }

            #[allow(clippy::manual_is_multiple_of)]
            let report_progress = matches % 25000 == 0;
            if report_progress {
                println!("Islenen mac: {} | Aktarilan oran: {}", matches, inserted);
            }
        }
    }

    tx.commit()?;

    println!("\nAktarim tamamlandi.");
    println!("Mac: {matches}");
    println!("Aktarilan oran: {inserted}");
    println!(
        "Aktarim suresi: {:.2} saniye",
        start.elapsed().as_secs_f64()
    );

    let index_start = Instant::now();

    conn.execute_batch(
        "
        CREATE INDEX idx_odds_values_lookup
        ON odds_values (ordinal, value, match_id);

        CREATE INDEX idx_odds_values_match
        ON odds_values (ordinal, match_id, value);
    ",
    )?;

    println!(
        "Ortak indeks suresi: {:.2} saniye",
        index_start.elapsed().as_secs_f64()
    );

    println!("\n========== PIYASA KAYITLARI ==========");

    for ordinal in [0i64, 65, 255] {
        let count: i64 = conn.query_row(
            "SELECT COUNT(*)
             FROM odds_values
             WHERE ordinal = ?1",
            [ordinal],
            |row| row.get(0),
        )?;

        println!("c{ordinal:03}: {count}");
    }

    println!("\n========== REFERANS SONUCLAR ==========");

    for ordinal in [0i64, 65] {
        let count: i64 = conn.query_row(
            "SELECT COUNT(*)
             FROM odds_values
             WHERE ordinal = ?1
               AND value >= 2.0
               AND value <= 3.0",
            [ordinal],
            |row| row.get(0),
        )?;

        println!("c{ordinal:03} | 2.00-3.00: {count}");
    }

    println!("\n========== BUTUNLUK ==========");

    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;

    println!("SQLite integrity: {integrity}");

    println!("\n========== BOYUT ==========");

    let pages: i64 = conn.query_row("PRAGMA page_count", [], |r| r.get(0))?;

    let page_size: i64 = conn.query_row("PRAGMA page_size", [], |r| r.get(0))?;

    println!(
        "Veritabani: {:.2} MB",
        pages as f64 * page_size as f64 / 1024.0 / 1024.0
    );

    println!("\n========== TAM TEST TAMAMLANDI ==========");

    Ok(())
}
