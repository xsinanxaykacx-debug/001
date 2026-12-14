use rusqlite::{params_from_iter, types::Value, Connection, OpenFlags};
use std::error::Error;
use std::time::Instant;

const DATE_KEY: &str = "CASE
    WHEN match_date GLOB '????-??-??' THEN match_date
    WHEN match_date GLOB '??/??/????'
    THEN substr(match_date, 7, 4) || '-' ||
         substr(match_date, 4, 2) || '-' ||
         substr(match_date, 1, 2)
    ELSE NULL END";

fn run_case(
    conn: &Connection,
    label: &str,
    date_filter: bool,
    date_first: bool,
) -> Result<(), Box<dyn Error>> {
    let from = if date_first {
        "matches INDEXED BY idx_matches_date_key
         CROSS JOIN odds_values ov"
    } else {
        "odds_values ov
         JOIN matches ON matches.id = ov.match_id"
    };

    let mut where_sql = String::from(
        "ov.match_id = matches.id
         AND ov.ordinal = ?
         AND ov.value >= ?
         AND ov.value <= ?",
    );

    let mut values = vec![Value::Integer(0), Value::Real(2.0), Value::Real(3.0)];

    if date_filter {
        where_sql.push_str(&format!(" AND ({}) >= ? AND ({}) <= ?", DATE_KEY, DATE_KEY));
        values.push(Value::Text("2025-01-01".to_string()));
        values.push(Value::Text("2025-07-11".to_string()));
    }

    let count_sql = format!("SELECT COUNT(*) FROM {} WHERE {}", from, where_sql);

    let page_sql = format!(
        "SELECT matches.id FROM {} WHERE {}
         ORDER BY {} ASC LIMIT 50",
        from, where_sql, DATE_KEY
    );

    println!("\n========== {} ==========", label);

    println!("--- COUNT QUERY PLAN ---");
    {
        let mut stmt = conn.prepare(&format!("EXPLAIN QUERY PLAN {}", count_sql))?;
        let rows = stmt.query_map(params_from_iter(values.iter()), |r| r.get::<_, String>(3))?;
        for row in rows {
            println!("{}", row?);
        }
    }

    println!("--- PAGE QUERY PLAN ---");
    {
        let mut stmt = conn.prepare(&format!("EXPLAIN QUERY PLAN {}", page_sql))?;
        let rows = stmt.query_map(params_from_iter(values.iter()), |r| r.get::<_, String>(3))?;
        for row in rows {
            println!("{}", row?);
        }
    }

    let expected: i64 =
        conn.query_row(&count_sql, params_from_iter(values.iter()), |r| r.get(0))?;

    let mut count_total = 0.0;
    let mut page_total = 0.0;

    for _ in 0..10 {
        let start = Instant::now();
        let count: i64 =
            conn.query_row(&count_sql, params_from_iter(values.iter()), |r| r.get(0))?;
        count_total += start.elapsed().as_secs_f64() * 1000.0;

        let start = Instant::now();
        let mut stmt = conn.prepare(&page_sql)?;
        let rows = stmt.query_map(params_from_iter(values.iter()), |r| r.get::<_, i64>(0))?;
        let ids: Vec<i64> = rows.collect::<Result<Vec<_>, _>>()?;
        page_total += start.elapsed().as_secs_f64() * 1000.0;

        if count != expected || ids.len() > 50 {
            return Err("Sonuç doğrulaması başarısız".into());
        }
    }

    println!("Beklenen eşleşme: {}", expected);
    println!("COUNT ortalama: {:.2} ms", count_total / 10.0);
    println!("SAYFALAMA ortalama: {:.2} ms", page_total / 10.0);
    println!(
        "Toplam ortalama: {:.2} ms",
        (count_total + page_total) / 10.0
    );

    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let path = r"..\dist\exor-normalized-order-test.db";

    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    println!("EXOR tarih/oran sorgu stratejisi testi");
    println!("Veritabanı: {}", path);

    run_case(&conn, "ORAN ONCELIKLI - TARIH FILTRESIZ", false, false)?;
    run_case(&conn, "TARIH ONCELIKLI - TARIH FILTRESIZ", false, true)?;
    run_case(&conn, "ORAN ONCELIKLI - TARIH FILTRELI", true, false)?;
    run_case(&conn, "TARIH ONCELIKLI - TARIH FILTRELI", true, true)?;

    Ok(())
}
