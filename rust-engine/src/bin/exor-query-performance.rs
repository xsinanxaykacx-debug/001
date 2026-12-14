use exor_engine::query::{query_matches, MatchFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;
use std::time::Instant;

fn explain(conn: &Connection, label: &str, sql: &str) -> rusqlite::Result<()> {
    println!("\n{label}");

    let mut stmt = conn.prepare(&format!("EXPLAIN QUERY PLAN {sql}"))?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(3))?;

    for row in rows {
        println!("  {}", row?);
    }

    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags("..\\dist\\exor.db", OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    let date_key = "CASE
        WHEN match_date GLOB '????-??-??' THEN match_date
        WHEN match_date GLOB '??/??/????'
        THEN substr(match_date, 7, 4) || '-' ||
             substr(match_date, 4, 2) || '-' ||
             substr(match_date, 1, 2)
        ELSE NULL END";

    explain(
        &conn,
        "HAM TARIH INDEKSI",
        "SELECT id FROM matches WHERE match_date >= '2025-01-01'",
    )?;

    explain(
        &conn,
        "NORMALIZE TARIH FILTRESI",
        &format!("SELECT id FROM matches WHERE ({date_key}) >= '2025-01-01'"),
    )?;

    explain(
        &conn,
        "NORMALIZE TARIH SIRALAMASI",
        &format!("SELECT id FROM matches ORDER BY ({date_key}) DESC LIMIT 10"),
    )?;

    println!("\n========== TEKRARLI PERFORMANS ==========");

    let filter = MatchFilter {
        date_from: Some("2025-01-01".into()),
        date_to: Some("2025-07-11".into()),
        ..Default::default()
    };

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
