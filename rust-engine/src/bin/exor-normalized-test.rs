use rusqlite::{params, Connection};
use std::error::Error;
use std::time::Instant;

fn parse_odds(raw: Option<String>) -> Option<f64> {
    let text = raw?;
    let text = text.trim();

    if text.is_empty() || text == "-" {
        return None;
    }

    let normalized = text.replace(",", ".");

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

fn benchmark(conn: &Connection, ordinal: i64, label: &str) -> Result<(), Box<dyn Error>> {
    let mut times = Vec::new();
    let mut total = 0i64;

    for _ in 0..10 {
        let start = Instant::now();

        total = conn.query_row(
            "SELECT COUNT(*)
             FROM odds_values
             WHERE ordinal = ?1
               AND value >= 2.0
               AND value <= 3.0",
            [ordinal],
            |row| row.get(0),
        )?;

        times.push(start.elapsed().as_secs_f64() * 1000.0);
    }

    let min = times.iter().copied().fold(f64::INFINITY, f64::min);
    let max = times.iter().copied().fold(0.0, f64::max);
    let avg = times.iter().sum::<f64>() / times.len() as f64;

    println!("\n{label}");
    println!("Eslesen mac: {total}");
    println!("Minimum: {:.2} ms", min);
    println!("Ortalama: {:.2} ms", avg);
    println!("Maksimum: {:.2} ms", max);

    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let path = r"..\dist\exor-normalized-test.db";
    let mut conn = Connection::open(path)?;

    println!("========== NORMALIZE ORAN TESTI ==========");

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

    println!("\nKaynak veriler okunuyor...");

    let source_rows = {
        let mut stmt = conn.prepare(
            "SELECT match_id, c000, c065
             FROM match_odds
             ORDER BY match_id",
        )?;

        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
            ))
        })?;

        rows.collect::<Result<Vec<_>, _>>()?
    };

    println!("Okunan mac: {}", source_rows.len());

    let tx = conn.transaction()?;

    let inserted = {
        let mut insert = tx.prepare(
            "INSERT INTO odds_values (match_id, ordinal, value)
             VALUES (?1, ?2, ?3)",
        )?;

        let mut count = 0usize;

        for (match_id, c000, c065) in source_rows {
            if let Some(value) = parse_odds(c000) {
                insert.execute(params![match_id, 0, value])?;
                count += 1;
            }

            if let Some(value) = parse_odds(c065) {
                insert.execute(params![match_id, 65, value])?;
                count += 1;
            }
        }

        count
    };

    tx.commit()?;

    println!("Aktarilan oran kaydi: {inserted}");

    let start = Instant::now();

    conn.execute_batch(
        "
        CREATE INDEX idx_odds_values_lookup
        ON odds_values (ordinal, value, match_id);
    ",
    )?;

    println!(
        "Ortak indeks olusturma: {:.2} saniye",
        start.elapsed().as_secs_f64()
    );

    println!("\n========== KAYIT SAYILARI ==========");

    for ordinal in [0i64, 65i64] {
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM odds_values WHERE ordinal = ?1",
            [ordinal],
            |row| row.get(0),
        )?;

        println!("c{ordinal:03}: {count}");
    }

    println!("\n========== SORGU PLANI ==========");

    let mut stmt = conn.prepare(
        "EXPLAIN QUERY PLAN
         SELECT COUNT(*)
         FROM odds_values
         WHERE ordinal = 0
           AND value >= 2.0
           AND value <= 3.0",
    )?;

    let rows = stmt.query_map([], |row| row.get::<_, String>(3))?;

    for row in rows {
        println!("{}", row?);
    }

    drop(stmt);

    println!("\n========== 10 TEKRARLI PERFORMANS ==========");

    benchmark(&conn, 0, "c000 | 2.00 - 3.00")?;
    benchmark(&conn, 65, "c065 | 2.00 - 3.00")?;

    println!("\n========== DOSYA BOYUTU ==========");

    let page_count: i64 = conn.query_row("PRAGMA page_count", [], |r| r.get(0))?;

    let page_size: i64 = conn.query_row("PRAGMA page_size", [], |r| r.get(0))?;

    println!(
        "Veritabani boyutu: {:.2} MB",
        page_count as f64 * page_size as f64 / 1024.0 / 1024.0
    );

    println!("\n========== TEST TAMAMLANDI ==========");

    Ok(())
}
