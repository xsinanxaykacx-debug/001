use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn parse_odds(value: &str) -> Option<f64> {
    let value = value.trim();

    if value.is_empty() || value == "-" {
        return None;
    }

    let normalized = value.replace(',', ".");
    let number = normalized.parse::<f64>().ok()?;

    if number.is_finite() && number > 0.0 {
        Some(number)
    } else {
        None
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags("..\\dist\\exor.db", OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    let mut stmt = conn.prepare(
        "SELECT m.id, m.match_date, m.home_team, m.away_team,
                o.c000
         FROM matches m
         JOIN match_odds o ON o.match_id = m.id
         ORDER BY m.id",
    )?;

    let mut rows = stmt.query([])?;

    let min_odds = 2.00;
    let max_odds = 3.00;

    let mut total = 0u64;
    let mut numeric = 0u64;
    let mut missing = 0u64;
    let mut matched = 0u64;
    let mut samples = 0usize;

    println!("========== MAÇ SONUCU / 1 ==========");
    println!("Oran araligi: {min_odds:.2} - {max_odds:.2}");

    while let Some(row) = rows.next()? {
        total += 1;

        let id: i64 = row.get(0)?;
        let date: String = row.get(1)?;
        let home: String = row.get(2)?;
        let away: String = row.get(3)?;
        let raw: Option<String> = row.get(4)?;

        let raw = raw.unwrap_or_default();

        let Some(odds) = parse_odds(&raw) else {
            missing += 1;
            continue;
        };

        numeric += 1;

        if odds >= min_odds && odds <= max_odds {
            matched += 1;

            if samples < 10 {
                println!("{id} | {date} | {home} - {away} | {raw} | {odds:.2}");
                samples += 1;
            }
        }
    }

    println!("\n========== SONUC ==========");
    println!("Toplam mac: {total}");
    println!("Sayisal oran: {numeric}");
    println!("Eksik/gecersiz: {missing}");
    println!("Eslesen mac: {matched}");

    Ok(())
}
