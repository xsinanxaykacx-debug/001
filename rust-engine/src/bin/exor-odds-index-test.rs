use rusqlite::Connection;
use std::error::Error;
use std::time::Instant;

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open(r"..\dist\exor-odds-index-test.db")?;

    let started = Instant::now();

    conn.execute_batch(
        "
        CREATE INDEX IF NOT EXISTS idx_odds_c000_numeric
        ON match_odds (
            CAST(REPLACE(TRIM(c000), ',', '.') AS REAL)
        )
        WHERE
            TRIM(c000) NOT IN ('', '-')
            AND REPLACE(TRIM(c000), ',', '.') NOT GLOB '*[^0-9.]*'
            AND REPLACE(TRIM(c000), ',', '.') <> '.'
            AND (
                LENGTH(REPLACE(TRIM(c000), ',', '.'))
                - LENGTH(REPLACE(
                    REPLACE(TRIM(c000), ',', '.'), '.', ''
                ))
            ) <= 1
            AND CAST(REPLACE(TRIM(c000), ',', '.') AS REAL) > 0;
    ",
    )?;

    println!(
        "Indeks olusturma: {:.2} saniye",
        started.elapsed().as_secs_f64()
    );

    let sql = "
        SELECT COUNT(*)
        FROM matches
        JOIN match_odds o ON o.match_id = matches.id
        WHERE
            TRIM(o.c000) NOT IN ('', '-')
            AND REPLACE(TRIM(o.c000), ',', '.') NOT GLOB '*[^0-9.]*'
            AND REPLACE(TRIM(o.c000), ',', '.') <> '.'
            AND (
                LENGTH(REPLACE(TRIM(o.c000), ',', '.'))
                - LENGTH(REPLACE(
                    REPLACE(TRIM(o.c000), ',', '.'), '.', ''
                ))
            ) <= 1
            AND CAST(REPLACE(TRIM(o.c000), ',', '.') AS REAL) > 0
            AND CAST(REPLACE(TRIM(o.c000), ',', '.') AS REAL) >= 2.0
            AND CAST(REPLACE(TRIM(o.c000), ',', '.') AS REAL) <= 3.0
    ";

    println!("\n--- INDEKS SONRASI SORGU PLANI ---");

    let mut explain = conn.prepare(&format!("EXPLAIN QUERY PLAN {sql}"))?;
    let rows = explain.query_map([], |row| row.get::<_, String>(3))?;

    for row in rows {
        println!("{}", row?);
    }

    println!("\n--- 10 TEKRARLI SAYIM TESTI ---");

    let mut times = Vec::new();
    let mut total = 0_i64;

    for _ in 0..10 {
        let start = Instant::now();
        total = conn.query_row(sql, [], |row| row.get(0))?;
        times.push(start.elapsed().as_secs_f64() * 1000.0);
    }

    let avg = times.iter().sum::<f64>() / times.len() as f64;
    let min = times.iter().copied().fold(f64::INFINITY, f64::min);
    let max = times.iter().copied().fold(0.0, f64::max);

    println!("Eslesen mac: {total}");
    println!("Minimum: {min:.2} ms");
    println!("Ortalama: {avg:.2} ms");
    println!("Maksimum: {max:.2} ms");

    Ok(())
}
