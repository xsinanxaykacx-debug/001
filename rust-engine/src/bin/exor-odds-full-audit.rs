use rusqlite::{Connection, OpenFlags};
use std::error::Error;

struct Stats {
    empty: u64,
    numeric: u64,
    comma: u64,
    dot: u64,
    invalid: u64,
    examples: Vec<String>,
}

impl Stats {
    fn new() -> Self {
        Self {
            empty: 0,
            numeric: 0,
            comma: 0,
            dot: 0,
            invalid: 0,
            examples: Vec::new(),
        }
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags("..\\dist\\exor.db", OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    let columns: Vec<(usize, String)> = {
        let mut stmt = conn.prepare("SELECT ordinal, name FROM market_columns ORDER BY ordinal")?;

        let mapped = stmt.query_map([], |r| {
            Ok((r.get::<_, i64>(0)? as usize, r.get::<_, String>(1)?))
        })?;

        mapped.collect::<Result<Vec<_>, _>>()?
    };

    let select = format!(
        "SELECT {} FROM match_odds ORDER BY match_id",
        (0..columns.len())
            .map(|i| format!("c{i:03}"))
            .collect::<Vec<_>>()
            .join(", ")
    );

    let mut stmt = conn.prepare(&select)?;
    let mut rows = stmt.query([])?;

    let mut stats: Vec<Stats> = (0..columns.len()).map(|_| Stats::new()).collect();

    let mut match_count = 0u64;

    while let Some(row) = rows.next()? {
        match_count += 1;

        for (i, s) in stats.iter_mut().enumerate().take(columns.len()) {
            let value: Option<String> = row.get(i)?;
            let value = value.unwrap_or_default();
            let value = value.trim();

            if value.is_empty() {
                s.empty += 1;
                continue;
            }

            if value.contains(',') {
                s.comma += 1;
            }

            if value.contains('.') {
                s.dot += 1;
            }

            let normalized = value.replace(',', ".");

            if (!value.contains(',') || !value.contains('.'))
                && normalized
                    .parse::<f64>()
                    .map(|v| v.is_finite())
                    .unwrap_or(false)
            {
                s.numeric += 1;
                continue;
            }

            s.invalid += 1;

            if s.examples.len() < 5 && !s.examples.iter().any(|x| x == value) {
                s.examples.push(value.to_string());
            }
        }
    }

    println!("Toplam mac: {match_count}");
    println!("Toplam sutun: {}", columns.len());

    let mut total_empty = 0u64;
    let mut total_numeric = 0u64;
    let mut total_invalid = 0u64;

    println!("\n========== SUTUN DENETIMI ==========");

    for (i, (ordinal, name)) in columns.iter().enumerate() {
        let s = &stats[i];

        total_empty += s.empty;
        total_numeric += s.numeric;
        total_invalid += s.invalid;

        if s.invalid > 0 || name.to_lowercase().contains("kaynak") {
            println!(
                "c{ordinal:03} | {name} | sayisal:{} bos:{} gecersiz:{} virgullu:{} noktali:{} | {}",
                s.numeric,
                s.empty,
                s.invalid,
                s.comma,
                s.dot,
                s.examples.join(" / ")
            );
        }
    }

    println!("\n========== GENEL SONUC ==========");
    println!("Bos hucre: {total_empty}");
    println!("Sayisal hucre: {total_numeric}");
    println!("Gecersiz hucre: {total_invalid}");

    Ok(())
}
