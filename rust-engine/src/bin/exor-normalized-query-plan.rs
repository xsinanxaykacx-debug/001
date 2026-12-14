use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn explain(
    conn: &Connection,
    name: &str,
    sql: &str,
    values: &[rusqlite::types::Value],
) -> Result<(), Box<dyn Error>> {
    println!("\n--- {} ---", name);

    let explain_sql = format!("EXPLAIN QUERY PLAN {}", sql);
    let mut stmt = conn.prepare(&explain_sql)?;

    let rows = stmt.query_map(rusqlite::params_from_iter(values.iter()), |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
        ))
    })?;

    for row in rows {
        let (id, parent, _, detail) = row?;
        println!("ID:{} PARENT:{} | {}", id, parent, detail);
    }

    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags(
        r"..\dist\exor-normalized-full-test.db",
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;

    let date_key = "
        CASE
            WHEN match_date GLOB '????-??-??' THEN match_date
            WHEN match_date GLOB '??/??/????'
            THEN substr(match_date, 7, 4) || '-' ||
                 substr(match_date, 4, 2) || '-' ||
                 substr(match_date, 1, 2)
            ELSE NULL
        END
    ";

    let count_sql = "
        SELECT COUNT(*)
        FROM matches
        JOIN odds_values ov ON ov.match_id = matches.id
        WHERE ov.ordinal = ?1
          AND ov.value >= ?2
          AND ov.value <= ?3
    ";

    let page_sql = format!(
        "SELECT id, match_date, match_time, league,
                home_team, away_team, ht_score, score
         FROM matches
         JOIN odds_values ov ON ov.match_id = matches.id
         WHERE ov.ordinal = ?1
           AND ov.value >= ?2
           AND ov.value <= ?3
         ORDER BY {}, id ASC
         LIMIT ?4 OFFSET ?5",
        date_key
    );

    let date_count_sql = format!(
        "SELECT COUNT(*)
         FROM matches
         JOIN odds_values ov ON ov.match_id = matches.id
         WHERE ({}) >= ?1
           AND ({}) <= ?2
           AND ov.ordinal = ?3
           AND ov.value >= ?4
           AND ov.value <= ?5",
        date_key, date_key
    );

    let date_page_sql = format!(
        "SELECT id, match_date, match_time, league,
                home_team, away_team, ht_score, score
         FROM matches
         JOIN odds_values ov ON ov.match_id = matches.id
         WHERE ({}) >= ?1
           AND ({}) <= ?2
           AND ov.ordinal = ?3
           AND ov.value >= ?4
           AND ov.value <= ?5
         ORDER BY {}, id ASC
         LIMIT ?6 OFFSET ?7",
        date_key, date_key, date_key
    );

    explain(
        &conn,
        "c000 COUNT",
        count_sql,
        &[0.into(), 2.0.into(), 3.0.into()],
    )?;

    explain(
        &conn,
        "c000 SAYFALAMA",
        &page_sql,
        &[0.into(), 2.0.into(), 3.0.into(), 10.into(), 0.into()],
    )?;

    explain(
        &conn,
        "TARIH + c000 COUNT",
        &date_count_sql,
        &[
            "2025-01-01".to_string().into(),
            "2025-07-11".to_string().into(),
            0.into(),
            2.0.into(),
            3.0.into(),
        ],
    )?;

    explain(
        &conn,
        "TARIH + c000 SAYFALAMA",
        &date_page_sql,
        &[
            "2025-01-01".to_string().into(),
            "2025-07-11".to_string().into(),
            0.into(),
            2.0.into(),
            3.0.into(),
            10.into(),
            0.into(),
        ],
    )?;

    println!("\n========== MEVCUT INDEKSLER ==========");

    let mut stmt = conn.prepare("PRAGMA index_list('odds_values')")?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;

    for row in rows {
        println!("{}", row?);
    }

    Ok(())
}
