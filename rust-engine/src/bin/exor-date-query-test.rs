use exor_engine::query::{query_matches, MatchFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags("..\\dist\\exor.db", OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    for (label, direction) in [
        ("ARTAN", SortDirection::Asc),
        ("AZALAN", SortDirection::Desc),
    ] {
        let result = query_matches(
            &conn,
            &MatchFilter::default(),
            SortField::Date,
            direction,
            5,
            0,
        )?;

        println!("\n========== {label} SIRALAMA ==========");

        for m in &result.matches {
            println!("{} | {}", m.date, m.home_team);
        }
    }

    for (label, date) in [
        ("2024 son gun", "2024-12-31"),
        ("2025 Temmuz", "2025-07-11"),
    ] {
        let filter = MatchFilter {
            date_from: Some(date.to_string()),
            date_to: Some(date.to_string()),
            ..Default::default()
        };

        let result = query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 3, 0)?;

        println!("\n{label}: {} kayit", result.total);

        for m in result.matches {
            println!("{} | {}", m.date, m.home_team);
        }
    }

    Ok(())
}
