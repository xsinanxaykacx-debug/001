use exor_engine::query::{query_matches, MatchFilter, OddsFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn invalid_test(conn: &Connection, name: &str, odds: OddsFilter) -> Result<bool, Box<dyn Error>> {
    let filter = MatchFilter {
        odds: Some(odds),
        ..Default::default()
    };

    let result = query_matches(conn, &filter, SortField::Date, SortDirection::Asc, 10, 0);

    let ok = result.is_err();

    println!(
        "{}: {}",
        name,
        if ok {
            "OK - REDDEDILDI"
        } else {
            "HATA - KABUL EDILDI"
        }
    );

    Ok(ok)
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags(
        r"..\dist\exor-normalized-candidate.db",
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;

    println!("========== GECERSIZ ORAN PARAMETRELERI ==========");

    let mut passed = 0;
    let mut total = 0;

    let tests = vec![
        (
            "Sutun 256",
            OddsFilter {
                ordinal: 256,
                min: Some(2.0),
                max: Some(3.0),
            },
        ),
        (
            "Minimum ve maksimum bos",
            OddsFilter {
                ordinal: 0,
                min: None,
                max: None,
            },
        ),
        (
            "Minimum sifir",
            OddsFilter {
                ordinal: 0,
                min: Some(0.0),
                max: Some(3.0),
            },
        ),
        (
            "Minimum negatif",
            OddsFilter {
                ordinal: 0,
                min: Some(-1.0),
                max: Some(3.0),
            },
        ),
        (
            "Minimum sonsuz",
            OddsFilter {
                ordinal: 0,
                min: Some(f64::INFINITY),
                max: None,
            },
        ),
        (
            "Minimum NaN",
            OddsFilter {
                ordinal: 0,
                min: Some(f64::NAN),
                max: None,
            },
        ),
        (
            "Minimum maksimumdan buyuk",
            OddsFilter {
                ordinal: 0,
                min: Some(4.0),
                max: Some(3.0),
            },
        ),
    ];

    for (name, odds) in tests {
        total += 1;
        if invalid_test(&conn, name, odds)? {
            passed += 1;
        }
    }

    println!("\n========== SAYFA LIMITI ==========");

    let filter = MatchFilter::default();

    let zero = query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 0, 0)?;

    let zero_ok = zero.limit == 1 && zero.matches.len() == 1;

    println!(
        "Limit 0 -> 1: {} | Gercek limit: {} | Kayit: {}",
        if zero_ok { "OK" } else { "HATA" },
        zero.limit,
        zero.matches.len()
    );

    total += 1;
    if zero_ok {
        passed += 1;
    }

    let oversized = query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 5000, 0)?;

    let oversized_ok = oversized.limit == 1000 && oversized.matches.len() == 1000;

    println!(
        "Limit 5000 -> 1000: {} | Gercek limit: {} | Kayit: {}",
        if oversized_ok { "OK" } else { "HATA" },
        oversized.limit,
        oversized.matches.len()
    );

    total += 1;
    if oversized_ok {
        passed += 1;
    }

    println!("\n========== SONUC ==========");
    println!("Basarili: {}/{}", passed, total);

    if passed != total {
        return Err("Parametre dogrulama testi basarisiz.".into());
    }

    println!("CANDIDATE VALIDATION TEST BASARILI");

    Ok(())
}
