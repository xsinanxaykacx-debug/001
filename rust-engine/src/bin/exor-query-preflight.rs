use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags("..\\dist\\exor.db", OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    println!("========== MARKET COLUMN ESLESMESI ==========");

    let mut stmt = conn.prepare(
        "SELECT ordinal, source_ordinal, name
         FROM market_columns
         ORDER BY ordinal
         LIMIT 20",
    )?;

    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, i64>(1)?,
            r.get::<_, String>(2)?,
        ))
    })?;

    for row in rows {
        let (ordinal, source, name) = row?;
        println!("{ordinal:>3} -> c{ordinal:03} | CSV:{source:>3} | {name}");
    }

    println!("\n========== TARIH ORNEKLERI ==========");

    let mut stmt = conn.prepare(
        "SELECT match_date, match_time, league, home_team, away_team
         FROM matches LIMIT 10",
    )?;

    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
            r.get::<_, String>(4)?,
        ))
    })?;

    for row in rows {
        let (date, time, league, home, away) = row?;
        println!("{date} {time} | {league} | {home} - {away}");
    }

    println!("\n========== ORAN DEGERLERI ==========");

    for col in ["c000", "c001", "c002", "c003", "c004"] {
        let sql = format!(
            "SELECT {col} FROM match_odds
             WHERE {col} IS NOT NULL AND TRIM({col}) <> ''
             LIMIT 8"
        );

        let mut stmt = conn.prepare(&sql)?;
        let values = stmt.query_map([], |r| r.get::<_, String>(0))?;

        print!("{col}: ");
        for value in values {
            print!("[{}] ", value?);
        }
        println!();
    }

    println!("\n========== SORGULAMA PLANLARI ==========");

    for (label, sql) in [
        ("Tarih", "EXPLAIN QUERY PLAN SELECT id FROM matches WHERE match_date = '2025-01-01'"),
        ("Lig", "EXPLAIN QUERY PLAN SELECT id FROM matches WHERE league = 'TEST'"),
        ("Ev sahibi", "EXPLAIN QUERY PLAN SELECT id FROM matches WHERE home_team = 'TEST'"),
        ("Tarih + lig", "EXPLAIN QUERY PLAN SELECT id FROM matches WHERE match_date >= '2025-01-01' AND league = 'TEST'"),
    ] {
        println!("\n{label}:");
        let mut stmt = conn.prepare(sql)?;
        let rows = stmt.query_map([], |r| {
            r.get::<_, String>(3)
        })?;

        for row in rows {
            println!("  {}", row?);
        }
    }

    Ok(())
}
