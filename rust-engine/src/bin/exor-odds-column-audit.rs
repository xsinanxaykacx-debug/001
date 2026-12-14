use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn parse_number(value: &str) -> bool {
    let value = value.trim();

    if value.is_empty() || value == "-" {
        return false;
    }

    value
        .replace(',', ".")
        .parse::<f64>()
        .map(|n| n.is_finite())
        .unwrap_or(false)
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags("..\\dist\\exor.db", OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    let mut names = conn.prepare(
        "SELECT ordinal, name
         FROM market_columns
         WHERE ordinal BETWEEN 0 AND 255
         ORDER BY ordinal",
    )?;

    let mut headers = Vec::new();
    let mapped = names.query_map([], |r| {
        Ok((r.get::<_, i64>(0)? as usize, r.get::<_, String>(1)?))
    })?;

    for item in mapped {
        headers.push(item?);
    }

    let columns = (0..256).map(|i| format!("c{i:03}")).collect::<Vec<_>>();

    let sql = format!("SELECT {} FROM match_odds", columns.join(", "));

    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query([])?;

    let mut numeric = [0u64; 256];
    let mut missing = [0u64; 256];
    let mut text_count = [0u64; 256];
    let mut samples: Vec<Vec<String>> = vec![Vec::new(); 256];

    let mut total_rows = 0u64;

    while let Some(row) = rows.next()? {
        total_rows += 1;

        for i in 0..256 {
            let value: Option<String> = row.get(i)?;
            let value = value.unwrap_or_default();
            let value = value.trim();

            if value.is_empty() || value == "-" {
                missing[i] += 1;
            } else if parse_number(value) {
                numeric[i] += 1;
            } else {
                text_count[i] += 1;

                if samples[i].len() < 3 && !samples[i].iter().any(|s| s == value) {
                    samples[i].push(value.to_string());
                }
            }
        }
    }

    println!("Toplam mac: {total_rows}");
    println!("========== 256 SUTUN TARAMASI ==========");

    for (ordinal, name) in headers {
        let i = ordinal;

        println!(
            "c{i:03} | {} | Sayisal: {} | Eksik: {} | Metin: {} | Ornek: {}",
            name,
            numeric[i],
            missing[i],
            text_count[i],
            if samples[i].is_empty() {
                "-".to_string()
            } else {
                samples[i].join(" / ")
            }
        );
    }

    Ok(())
}
