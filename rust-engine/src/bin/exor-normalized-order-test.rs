use rusqlite::{Connection, OpenFlags};
use std::error::Error;
use std::time::Instant;

fn main() -> Result<(), Box<dyn Error>> {
    let source = r"..\dist\exor-normalized-full-test.db";
    let test = r"..\dist\exor-normalized-order-test.db";

    if std::path::Path::new(test).exists() {
        return Err("Test DB zaten var. Üzerine yazılmadı.".into());
    }

    std::fs::copy(source, test)?;

    let conn = Connection::open_with_flags(test, OpenFlags::SQLITE_OPEN_READ_WRITE)?;

    println!("Yeni test indeksi oluşturuluyor...");

    let start = Instant::now();

    conn.execute_batch(
        "
        CREATE INDEX idx_odds_values_match
        ON odds_values(ordinal, match_id, value);
    ",
    )?;

    println!("İndeks süresi: {:.2} sn", start.elapsed().as_secs_f64());

    let sql = "
        SELECT matches.id, matches.match_date
        FROM odds_values ov
        JOIN matches ON matches.id = ov.match_id
        WHERE ov.ordinal = 0
          AND ov.value >= 2.0
          AND ov.value <= 3.0
        ORDER BY matches.match_date
        LIMIT 10
    ";

    println!("\n--- YENİ İNDEKS SORGU PLANI ---");

    let mut stmt = conn.prepare(&format!("EXPLAIN QUERY PLAN {}", sql))?;

    let rows = stmt.query_map([], |row| row.get::<_, String>(3))?;

    for row in rows {
        println!("{}", row?);
    }

    println!("\n--- 10 TEKRAR PERFORMANS ---");

    let mut times = Vec::new();

    for i in 0..11 {
        let start = Instant::now();

        let mut stmt = conn.prepare(sql)?;
        let mut rows = stmt.query([])?;

        while rows.next()?.is_some() {}

        if i > 0 {
            times.push(start.elapsed().as_secs_f64() * 1000.0);
        }
    }

    let avg = times.iter().sum::<f64>() / times.len() as f64;
    println!("Ortalama: {:.2} ms", avg);

    Ok(())
}
