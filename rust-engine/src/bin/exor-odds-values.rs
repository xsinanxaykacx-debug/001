use rusqlite::{Connection, OpenFlags};
use std::collections::HashMap;
use std::error::Error;

fn numeric(s: &str) -> bool {
    let s = s.trim();

    if s.is_empty() || (s.contains(',') && s.contains('.')) {
        return false;
    }

    s.replace(',', ".")
        .parse::<f64>()
        .map(|v| v.is_finite())
        .unwrap_or(false)
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags("..\\dist\\exor.db", OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    println!("========== YENI / METADATA SUTUNLARI ==========");

    let mut meta = conn.prepare(
        "SELECT ordinal, name
         FROM market_columns
         WHERE ordinal BETWEEN 256 AND 325
         ORDER BY ordinal",
    )?;

    let mapped = meta.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;

    for item in mapped {
        let (ordinal, name) = item?;
        println!("c{ordinal:03} | {name}");
    }

    let targets = [0usize, 3, 6, 119, 256, 265, 275, 325];

    let sql = format!(
        "SELECT {} FROM match_odds",
        targets
            .iter()
            .map(|i| format!("c{i:03}"))
            .collect::<Vec<_>>()
            .join(", ")
    );

    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query([])?;

    let mut values: Vec<HashMap<String, u64>> =
        (0..targets.len()).map(|_| HashMap::new()).collect();

    while let Some(row) = rows.next()? {
        for (i, counts) in values.iter_mut().enumerate() {
            let value: Option<String> = row.get(i)?;
            let value = value.unwrap_or_default().trim().to_string();

            if !value.is_empty() && !numeric(&value) {
                *counts.entry(value).or_insert(0) += 1;
            }
        }
    }

    println!("\n========== SAYISAL OLMAYAN DEGERLER ==========");

    for (i, ordinal) in targets.iter().enumerate() {
        println!("\nc{ordinal:03}");

        let mut sorted: Vec<_> = values[i].iter().collect();
        sorted.sort_by(|a, b| b.1.cmp(a.1));

        for (value, count) in sorted.iter().take(20) {
            println!("  {:>8} | {}", count, value);
        }

        println!("  Benzersiz metin: {}", values[i].len());
    }

    Ok(())
}
