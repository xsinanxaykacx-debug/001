use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn parse_odds(s: &str) -> bool {
    let s = s.trim();

    if s.is_empty() || s.contains(',') && s.contains('.') {
        return false;
    }

    let normalized = s.replace(',', ".");

    normalized
        .parse::<f64>()
        .map(|v| v.is_finite())
        .unwrap_or(false)
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags("..\\dist\\exor.db", OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    let columns: Vec<(i64, String)> = {
        let mut stmt = conn.prepare(
            "SELECT ordinal, name
             FROM market_columns
             ORDER BY ordinal",
        )?;

        let result = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<Result<Vec<_>, _>>()?;

        result
    };

    println!("Oran sutunu sayisi: {}", columns.len());

    let select = format!(
        "SELECT {} FROM match_odds ORDER BY match_id LIMIT 2000",
        (0..columns.len())
            .map(|i| format!("c{i:03}"))
            .collect::<Vec<_>>()
            .join(", ")
    );

    let mut stmt = conn.prepare(&select)?;
    let mut rows = stmt.query([])?;

    let mut empty = 0usize;
    let mut numeric = 0usize;
    let mut comma = 0usize;
    let mut dot = 0usize;
    let mut invalid = 0usize;
    let mut total = 0usize;

    let mut samples: Vec<Vec<String>> = vec![Vec::new(); columns.len()];

    while let Some(row) = rows.next()? {
        for (i, column_samples) in samples.iter_mut().enumerate() {
            let value: Option<String> = row.get(i)?;
            let value = value.unwrap_or_default();
            let value = value.trim();

            total += 1;

            if value.is_empty() {
                empty += 1;
                continue;
            }

            if value.contains(',') {
                comma += 1;
            }

            if value.contains('.') {
                dot += 1;
            }

            if parse_odds(value) {
                numeric += 1;
            } else {
                invalid += 1;
            }

            if column_samples.len() < 4 && !column_samples.iter().any(|x| x == value) {
                column_samples.push(value.to_string());
            }
        }
    }

    println!("\n========== ILK 2000 MAC VERI OZETI ==========");
    println!("Toplam hucre: {total}");
    println!("Bos: {empty}");
    println!("Dolu: {}", total - empty);
    println!("Sayisal: {numeric}");
    println!("Virgullu: {comma}");
    println!("Noktali: {dot}");
    println!("Sayisal olmayan: {invalid}");

    println!("\n========== ILK 40 ORAN SUTUNU ==========");

    for (ordinal, name) in columns.iter().take(40) {
        let i = *ordinal as usize;

        println!("c{i:03} | {name} | {}", samples[i].join(" / "));
    }

    println!("\n========== SAYISAL OLMAYAN ORNEKLER ==========");

    let mut shown = 0;

    for (ordinal, name) in &columns {
        let i = *ordinal as usize;

        let bad: Vec<&String> = samples[i].iter().filter(|v| !parse_odds(v)).collect();

        if !bad.is_empty() {
            println!(
                "c{i:03} | {name} | {}",
                bad.iter()
                    .map(|v| v.as_str())
                    .collect::<Vec<_>>()
                    .join(" / ")
            );

            shown += 1;

            if shown >= 30 {
                break;
            }
        }
    }

    Ok(())
}
