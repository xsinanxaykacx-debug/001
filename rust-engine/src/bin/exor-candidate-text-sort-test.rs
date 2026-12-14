use exor_engine::query::{query_matches, MatchFilter, OddsFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn ordered(values: Vec<String>, desc: bool) -> bool {
    values
        .windows(2)
        .all(|p| if desc { p[0] >= p[1] } else { p[0] <= p[1] })
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags(
        r"..\dist\exor-normalized-candidate.db",
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;

    let filter = MatchFilter {
        odds: Some(OddsFilter {
            ordinal: 0,
            min: Some(2.0),
            max: Some(3.0),
        }),
        ..Default::default()
    };

    let tests = [
        ("Lig ASC", SortField::League, SortDirection::Asc, 0),
        ("Lig DESC", SortField::League, SortDirection::Desc, 0),
        ("Ev sahibi ASC", SortField::HomeTeam, SortDirection::Asc, 1),
        (
            "Ev sahibi DESC",
            SortField::HomeTeam,
            SortDirection::Desc,
            1,
        ),
        ("Deplasman ASC", SortField::AwayTeam, SortDirection::Asc, 2),
        (
            "Deplasman DESC",
            SortField::AwayTeam,
            SortDirection::Desc,
            2,
        ),
    ];

    println!("========== ORAN + METIN SIRALAMA ==========");

    let mut passed = 0;

    for (name, field, direction, key_type) in tests {
        let result = query_matches(&conn, &filter, field, direction, 1000, 0)?;

        let values: Vec<String> = result
            .matches
            .iter()
            .map(|m| match key_type {
                0 => m.league.clone(),
                1 => m.home_team.clone(),
                _ => m.away_team.clone(),
            })
            .collect();

        let desc = matches!(direction, SortDirection::Desc);
        let sort_ok = ordered(values, desc);
        let count_ok = result.total == 71628;
        let ok = sort_ok && count_ok;

        println!(
            "{}: {} | Toplam: {} | S?ralama: {}",
            name,
            if ok { "OK" } else { "HATA" },
            result.total,
            if sort_ok { "OK" } else { "HATA" }
        );

        if ok {
            passed += 1;
        }
    }

    println!("\n========== SONUC ==========");
    println!("Basarili: {}/6", passed);

    if passed != 6 {
        return Err("Metin siralama testleri basarisiz.".into());
    }

    println!("CANDIDATE TEXT SORT TEST BASARILI");

    Ok(())
}
