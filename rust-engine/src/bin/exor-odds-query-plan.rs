use rusqlite::Connection;
use std::error::Error;

fn explain(conn: &Connection, label: &str, sql: &str) -> Result<(), Box<dyn Error>> {
    println!("\n--- {label} ---");

    let mut stmt = conn.prepare(&format!("EXPLAIN QUERY PLAN {sql}"))?;

    let rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
        ))
    })?;

    for row in rows {
        let (id, parent, _, detail) = row?;
        println!("id={id} parent={parent} | {detail}");
    }

    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open(r"..\dist\exor.db")?;

    let odds = "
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

    let date_odds = "
        SELECT COUNT(*)
        FROM matches
        JOIN match_odds o ON o.match_id = matches.id
        WHERE
            CASE
                WHEN matches.match_date GLOB '????-??-??'
                    THEN matches.match_date
                WHEN matches.match_date GLOB '??/??/????'
                    THEN substr(matches.match_date, 7, 4) || '-'
                         || substr(matches.match_date, 4, 2) || '-'
                         || substr(matches.match_date, 1, 2)
                ELSE NULL
            END >= '2025-01-01'
            AND
            CASE
                WHEN matches.match_date GLOB '????-??-??'
                    THEN matches.match_date
                WHEN matches.match_date GLOB '??/??/????'
                    THEN substr(matches.match_date, 7, 4) || '-'
                         || substr(matches.match_date, 4, 2) || '-'
                         || substr(matches.match_date, 1, 2)
                ELSE NULL
            END <= '2025-07-11'
            AND TRIM(o.c000) NOT IN ('', '-')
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

    explain(&conn, "SADECE ORAN FILTRESI", odds)?;
    explain(&conn, "TARIH + ORAN FILTRESI", date_odds)?;

    println!("\n--- MATCH_ODDS INDEKSLERI ---");

    let mut stmt = conn.prepare("PRAGMA index_list('match_odds')")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(1)?, row.get::<_, i64>(2)?))
    })?;

    for row in rows {
        let (name, unique) = row?;
        println!("{name} | unique={unique}");
    }

    Ok(())
}
