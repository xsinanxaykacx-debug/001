use exor_engine::query::{query_matches, MatchFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;
use std::time::Instant;

const DATE_KEY: &str = "CASE
    WHEN match_date GLOB '????-??-??' THEN match_date
    WHEN match_date GLOB '??/??/????'
    THEN substr(match_date, 7, 4) || '-' ||
         substr(match_date, 4, 2) || '-' ||
         substr(match_date, 1, 2)
    ELSE NULL END";

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags(
        "..\\dist\\exor-performance-test.db",
        OpenFlags::SQLITE_OPEN_READ_WRITE,
    )?;

    conn.execute_batch(&format!(
        "CREATE INDEX IF NOT EXISTS idx_matches_date_key
         ON matches ({DATE_KEY});"
    ))?;

    println!("Tarih expression index olusturuldu.");

    for (label, sql) in [
        (
            "TARIH FILTRESI",
            format!("SELECT id FROM matches WHERE ({DATE_KEY}) >= '2025-01-01'"),
        ),
        (
            "TARIH SIRALAMASI",
            format!("SELECT id FROM matches ORDER BY ({DATE_KEY}) DESC LIMIT 10"),
        ),
    ] {
        println!("\n{label}");
        let mut stmt = conn.prepare(&format!("EXPLAIN QUERY PLAN {sql}"))?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(3))?;

        for row in rows {
            println!("  {}", row?);
        }
    }

    let filter = MatchFilter {
        date_from: Some("2025-01-01".into()),
        date_to: Some("2025-07-11".into()),
        ..Default::default()
    };

    println!("\n========== PERFORMANS ==========");

    for i in 1..=5 {
        let start = Instant::now();

        let result = query_matches(&conn, &filter, SortField::Date, SortDirection::Desc, 50, 0)?;

        println!(
            "Tur {i}: {} kayit | API: {} ms | Toplam: {} ms",
            result.matches.len(),
            result.elapsed_ms,
            start.elapsed().as_millis()
        );
    }

    Ok(())
}
