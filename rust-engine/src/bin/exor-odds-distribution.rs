use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags("..\\dist\\exor.db", OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    let selected = [
        (0, "Maç Sonucu 1"),
        (54, "0,5 Alt"),
        (65, "Karşılıklı Gol Var"),
        (90, "Maç Skoru 1-0"),
        (119, "Gol Atacak Takımlar"),
        (143, "Korner Alt"),
        (165, "Kart Alt"),
        (200, "Handikaplı Maç Sonucu"),
        (224, "Handikaplı Maç Sonucu 0:3"),
        (255, "Korner Üst"),
    ];

    for (ordinal, label) in selected {
        let column = format!("c{ordinal:03}");
        let sql = format!("SELECT {column} FROM match_odds");

        let mut stmt = conn.prepare(&sql)?;
        let mut rows = stmt.query([])?;

        let mut count = 0u64;
        let mut zero_or_negative = 0u64;
        let mut below_one = 0u64;
        let mut above_100 = 0u64;
        let mut min = f64::MAX;
        let mut max = f64::MIN;
        let mut samples = Vec::new();

        while let Some(row) = rows.next()? {
            let raw: Option<String> = row.get(0)?;
            let raw = raw.unwrap_or_default();
            let value = raw.trim().replace(',', ".");

            let Ok(number) = value.parse::<f64>() else {
                continue;
            };

            if !number.is_finite() {
                continue;
            }

            count += 1;
            min = min.min(number);
            max = max.max(number);

            if number <= 0.0 {
                zero_or_negative += 1;
            }
            if number > 0.0 && number < 1.0 {
                below_one += 1;
            }
            if number > 100.0 {
                above_100 += 1;
            }

            if samples.len() < 8 {
                samples.push(raw);
            }
        }

        println!("\n{column} | {label}");
        println!("Sayisal: {count}");
        if count > 0 {
            println!("Minimum: {min}");
            println!("Maksimum: {max}");
        }
        println!("Sifir/negatif: {zero_or_negative}");
        println!("0-1 arasi: {below_one}");
        println!("100 ustu: {above_100}");
        println!("Ornekler: {}", samples.join(" | "));
    }

    Ok(())
}
