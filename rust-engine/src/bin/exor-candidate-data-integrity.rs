use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn parse_odds(raw: Option<String>) -> Option<f64> {
    let value = raw?;
    let value = value.trim();

    if value.is_empty() || value == "-" {
        return None;
    }

    let normalized = value.replace(",", ".");

    let mut dots = 0;

    for ch in normalized.chars() {
        if ch == '.' {
            dots += 1;
            if dots > 1 {
                return None;
            }
        } else if !ch.is_ascii_digit() {
            return None;
        }
    }

    let number = normalized.parse::<f64>().ok()?;

    if number.is_finite() && number > 0.0 {
        Some(number)
    } else {
        None
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags(
        r"..\dist\exor-normalized-candidate.db",
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;

    let match_count: i64 = conn.query_row("SELECT COUNT(*) FROM matches", [], |r| r.get(0))?;

    let normalized_count: i64 =
        conn.query_row("SELECT COUNT(*) FROM odds_values", [], |r| r.get(0))?;

    println!("========== BASLANGIC ==========");
    println!("Mac sayisi: {}", match_count);
    println!("Normalize oran kaydi: {}", normalized_count);
    println!("256 oran sutunu taranacak.");

    let mut total_cells: u64 = 0;
    let mut expected_values: u64 = 0;
    let mut matched_values: u64 = 0;
    let mut missing_values: u64 = 0;
    let mut unexpected_values: u64 = 0;
    let mut different_values: u64 = 0;

    for ordinal in 0..256usize {
        let column = format!("c{:03}", ordinal);

        let sql = format!(
            "SELECT m.{column}, o.value
             FROM match_odds m
             LEFT JOIN odds_values o
               ON o.match_id = m.match_id
              AND o.ordinal = {ordinal}
             ORDER BY m.match_id"
        );

        let mut stmt = conn.prepare(&sql)?;
        let mut rows = stmt.query([])?;

        let mut column_expected = 0u64;
        let mut column_matched = 0u64;
        let mut column_missing = 0u64;
        let mut column_unexpected = 0u64;
        let mut column_different = 0u64;

        while let Some(row) = rows.next()? {
            let raw: Option<String> = row.get(0)?;
            let actual: Option<f64> = row.get(1)?;

            total_cells += 1;

            let expected = parse_odds(raw);

            match (expected, actual) {
                (Some(expected), Some(actual)) => {
                    column_expected += 1;

                    if (expected - actual).abs() <= expected.abs().max(1.0) * 1e-12 {
                        column_matched += 1;
                    } else {
                        column_different += 1;
                    }
                }
                (Some(_), None) => {
                    column_expected += 1;
                    column_missing += 1;
                }
                (None, Some(_)) => {
                    column_unexpected += 1;
                }
                (None, None) => {}
            }
        }

        expected_values += column_expected;
        matched_values += column_matched;
        missing_values += column_missing;
        unexpected_values += column_unexpected;
        different_values += column_different;

        if (ordinal + 1) % 32 == 0 || ordinal == 255 {
            println!(
                "c{:03} | Beklenen: {} | Eslesen: {} | Eksik: {} | Fazla: {} | Farkli: {}",
                ordinal,
                column_expected,
                column_matched,
                column_missing,
                column_unexpected,
                column_different
            );
        }
    }

    println!("\n========== GENEL SONUC ==========");
    println!("Taranan hucre: {}", total_cells);
    println!("Beklenen normalize kayit: {}", expected_values);
    println!("Eslesen kayit: {}", matched_values);
    println!("Eksik kayit: {}", missing_values);
    println!("Fazla kayit: {}", unexpected_values);
    println!("Deger farki: {}", different_values);
    println!("Normalize tablo toplam: {}", normalized_count);

    let ok = total_cells == match_count as u64 * 256
        && expected_values == normalized_count as u64
        && matched_values == expected_values
        && missing_values == 0
        && unexpected_values == 0
        && different_values == 0;

    println!("\nSONUC: {}", if ok { "BASARILI" } else { "HATA" });

    if !ok {
        return Err("Kaynak ve normalize veri uyusmazligi bulundu.".into());
    }

    Ok(())
}
