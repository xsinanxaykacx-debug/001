use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags("..\\dist\\exor.db", OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    println!("========== TARIH FORMAT DAGILIMI ==========");

    let patterns = [
        ("ISO YYYY-MM-DD", "????-??-??"),
        ("Slash DD/MM/YYYY", "??/??/????"),
        ("Nokta DD.MM.YYYY", "??.??.????"),
        ("Bos veya NULL", ""),
    ];

    for (label, pattern) in patterns {
        let sql = if pattern.is_empty() {
            "SELECT COUNT(*) FROM matches WHERE match_date IS NULL OR TRIM(match_date) = ''"
                .to_string()
        } else {
            format!("SELECT COUNT(*) FROM matches WHERE match_date GLOB '{pattern}'")
        };

        let count: i64 = conn.query_row(&sql, [], |r| r.get(0))?;
        println!("{label}: {count}");
    }

    let other: i64 = conn.query_row(
        "SELECT COUNT(*) FROM matches
         WHERE match_date IS NOT NULL
         AND TRIM(match_date) <> ''
         AND match_date NOT GLOB '????-??-??'
         AND match_date NOT GLOB '??/??/????'
         AND match_date NOT GLOB '??.??.????'",
        [],
        |r| r.get(0),
    )?;

    println!("Diger formatlar: {other}");

    println!("\n========== ISO DISI ORNEKLER ==========");

    let mut stmt = conn.prepare(
        "SELECT DISTINCT match_date
         FROM matches
         WHERE match_date IS NOT NULL
         AND TRIM(match_date) <> ''
         AND match_date NOT GLOB '????-??-??'
         ORDER BY match_date
         LIMIT 25",
    )?;

    let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;

    for row in rows {
        println!("{}", row?);
    }

    println!("\n========== ILK VE SON 10 HAM TARIH ==========");

    for (label, order) in [("Ilk", "ASC"), ("Son", "DESC")] {
        println!("{label}:");

        let sql = format!(
            "SELECT match_date, match_time
             FROM matches ORDER BY match_date {order} LIMIT 10"
        );

        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;

        for row in rows {
            let (date, time) = row?;
            println!("  {date} {time}");
        }
    }

    Ok(())
}
