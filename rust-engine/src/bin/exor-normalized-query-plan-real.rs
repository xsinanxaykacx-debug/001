use rusqlite::{params_from_iter, types::Value, Connection, OpenFlags};
use std::error::Error;

const DATE_KEY: &str = "CASE
    WHEN match_date GLOB '????-??-??' THEN match_date
    WHEN match_date GLOB '??/??/????'
    THEN substr(match_date, 7, 4) || '-' ||
         substr(match_date, 4, 2) || '-' ||
         substr(match_date, 1, 2)
    ELSE NULL END";

fn explain(conn: &Connection, label: &str, date_filter: bool) -> Result<(), Box<dyn Error>> {
    let mut conditions = vec![
        "ov.match_id = matches.id".to_string(),
        "ov.ordinal = ?".to_string(),
        "ov.value >= ?".to_string(),
        "ov.value <= ?".to_string(),
    ];

    let mut values = vec![Value::Integer(0), Value::Real(2.0), Value::Real(3.0)];

    if date_filter {
        conditions.push(format!("({DATE_KEY}) >= ?"));
        values.push(Value::Text("2025-01-01".into()));

        conditions.push(format!("({DATE_KEY}) <= ?"));
        values.push(Value::Text("2025-07-11".into()));
    }

    let from_sql = "matches INDEXED BY idx_matches_date_key CROSS JOIN odds_values ov";

    let where_sql = format!("WHERE {}", conditions.join(" AND "));

    let count_sql = format!("SELECT COUNT(*) FROM {from_sql} {where_sql}");

    let page_sql = format!(
        "SELECT id, match_date, match_time, league,
                home_team, away_team, ht_score, score
         FROM {from_sql}
         {where_sql}
         ORDER BY {DATE_KEY} ASC, id ASC
         LIMIT ? OFFSET ?"
    );

    println!("\n========== {label} ==========");

    for (name, sql, page) in [
        ("COUNT", count_sql.as_str(), false),
        ("SAYFALAMA", page_sql.as_str(), true),
    ] {
        println!("\n--- {name} ---");

        let explain_sql = format!("EXPLAIN QUERY PLAN {sql}");
        let mut stmt = conn.prepare(&explain_sql)?;

        let mut params = values.clone();

        if page {
            params.push(Value::Integer(10));
            params.push(Value::Integer(0));
        }

        let rows = stmt.query_map(params_from_iter(params.iter()), |row| {
            row.get::<_, String>(3)
        })?;

        for row in rows {
            println!("{}", row?);
        }
    }

    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags(
        r"..\dist\exor-normalized-order-test.db",
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;

    explain(&conn, "GERCEK QUERY - TARIH FILTRESIZ", false)?;
    explain(&conn, "GERCEK QUERY - TARIH FILTRELI", true)?;

    Ok(())
}
