use exor_engine::query::{query_matches, MatchFilter, OddsFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;
use std::time::Instant;

fn benchmark(
    conn: &Connection,
    name: &str,
    filter: MatchFilter,
    expected: i64,
) -> Result<(), Box<dyn Error>> {
    let mut times = Vec::new();

    for i in 0..11 {
        let start = Instant::now();

        let result = query_matches(conn, &filter, SortField::Date, SortDirection::Asc, 10, 0)?;

        let elapsed = start.elapsed().as_secs_f64() * 1000.0;

        if result.total != expected {
            return Err(
                format!("{}: beklenen {}, bulunan {}", name, expected, result.total).into(),
            );
        }

        if i > 0 {
            times.push(elapsed);
        }
    }

    let avg = times.iter().sum::<f64>() / times.len() as f64;
    let min = times.iter().copied().fold(f64::INFINITY, f64::min);
    let max = times.iter().copied().fold(0.0_f64, f64::max);

    println!(
        "{} | Ortalama: {:.2} ms | Min: {:.2} ms | Max: {:.2} ms",
        name, avg, min, max
    );

    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags(
        r"..\dist\exor-normalized-order-test.db",
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;

    println!("========== 10 TEKRARLI QUERY BENCHMARK ==========");

    benchmark(
        &conn,
        "c000 2-3",
        MatchFilter {
            odds: Some(OddsFilter {
                ordinal: 0,
                min: Some(2.0),
                max: Some(3.0),
            }),
            ..Default::default()
        },
        71628,
    )?;

    benchmark(
        &conn,
        "c065 2-3",
        MatchFilter {
            odds: Some(OddsFilter {
                ordinal: 65,
                min: Some(2.0),
                max: Some(3.0),
            }),
            ..Default::default()
        },
        21430,
    )?;

    benchmark(
        &conn,
        "Tarih + c000 2-3",
        MatchFilter {
            date_from: Some("2025-01-01".into()),
            date_to: Some("2025-07-11".into()),
            odds: Some(OddsFilter {
                ordinal: 0,
                min: Some(2.0),
                max: Some(3.0),
            }),
            ..Default::default()
        },
        7895,
    )?;

    Ok(())
}
