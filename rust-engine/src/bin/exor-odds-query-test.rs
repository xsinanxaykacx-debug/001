use exor_engine::query::{query_matches, MatchFilter, OddsFilter, SortDirection, SortField};
use rusqlite::Connection;
use std::error::Error;
use std::time::Instant;

fn benchmark(conn: &Connection, label: &str, filter: &MatchFilter) -> Result<(), Box<dyn Error>> {
    // Önbelleği ısıt.
    let _ = query_matches(conn, filter, SortField::Date, SortDirection::Desc, 10, 0)?;

    let mut times = Vec::new();
    let mut expected_total = None;

    for _ in 0..10 {
        let started = Instant::now();

        let result = query_matches(conn, filter, SortField::Date, SortDirection::Desc, 10, 0)?;

        let elapsed = started.elapsed().as_secs_f64() * 1000.0;

        if let Some(previous) = expected_total {
            assert_eq!(
                result.total, previous,
                "Tekrarlı sorgularda sonuç sayısı değişti!"
            );
        } else {
            expected_total = Some(result.total);
        }

        times.push(elapsed);
    }

    let min = times.iter().copied().fold(f64::INFINITY, f64::min);
    let max = times.iter().copied().fold(0.0, f64::max);
    let avg = times.iter().sum::<f64>() / times.len() as f64;

    println!("\n{label}");
    println!("Eslesen mac: {}", expected_total.unwrap_or(0));
    println!("Tekrar: 10");
    println!("Minimum: {:.2} ms", min);
    println!("Ortalama: {:.2} ms", avg);
    println!("Maksimum: {:.2} ms", max);

    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open(r"..\dist\exor.db")?;

    println!("========== EXOR SORGU PERFORMANSI ==========");

    let odds = MatchFilter {
        odds: Some(OddsFilter {
            ordinal: 0,
            min: Some(2.0),
            max: Some(3.0),
        }),
        ..Default::default()
    };

    benchmark(&conn, "c000 | 2.00 - 3.00", &odds)?;

    let combined = MatchFilter {
        date_from: Some("2025-01-01".into()),
        date_to: Some("2025-07-11".into()),
        odds: Some(OddsFilter {
            ordinal: 0,
            min: Some(2.0),
            max: Some(3.0),
        }),
        ..Default::default()
    };

    benchmark(&conn, "Tarih + c000 oran filtresi", &combined)?;

    let other_market = MatchFilter {
        odds: Some(OddsFilter {
            ordinal: 65,
            min: Some(2.0),
            max: Some(3.0),
        }),
        ..Default::default()
    };

    benchmark(&conn, "c065 | 2.00 - 3.00", &other_market)?;

    println!("\n========== PERFORMANS TESTI TAMAMLANDI ==========");

    Ok(())
}
