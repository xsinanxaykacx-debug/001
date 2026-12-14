use exor_engine::query::{query_matches, MatchFilter, OddsFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn run_test(
    conn: &Connection,
    name: &str,
    filter: MatchFilter,
    expected: i64,
) -> Result<bool, Box<dyn Error>> {
    let result = query_matches(conn, &filter, SortField::Date, SortDirection::Asc, 10, 0)?;

    let ok = result.total == expected;

    println!(
        "{} | Beklenen: {} | Gerçek: {} | Süre: {} ms | {}",
        name,
        expected,
        result.total,
        result.elapsed_ms,
        if ok { "OK" } else { "HATA" }
    );

    Ok(ok)
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags(
        r"..\dist\exor-normalized-order-test.db",
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;

    println!("========== NORMALIZE QUERY TEST ==========");

    let mut passed = 0;
    let mut total = 0;

    let tests = [
        (
            "c000 oran 2-3",
            MatchFilter {
                odds: Some(OddsFilter {
                    ordinal: 0,
                    min: Some(2.0),
                    max: Some(3.0),
                }),
                ..Default::default()
            },
            71628,
        ),
        (
            "c065 oran 2-3",
            MatchFilter {
                odds: Some(OddsFilter {
                    ordinal: 65,
                    min: Some(2.0),
                    max: Some(3.0),
                }),
                ..Default::default()
            },
            21430,
        ),
        (
            "Tarih + c000 oran 2-3",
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
        ),
    ];

    for (name, filter, expected) in tests {
        total += 1;
        if run_test(&conn, name, filter, expected)? {
            passed += 1;
        }
    }

    println!("\n========== SONUC ==========");
    println!("Başarılı: {}/{}", passed, total);

    if passed != total {
        return Err("Bir veya daha fazla sorgu testi başarısız.".into());
    }

    println!("NORMALIZE QUERY TEST BASARILI");

    Ok(())
}
