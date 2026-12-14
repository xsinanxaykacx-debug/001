use exor_engine::query::{query_matches, MatchFilter, OddsFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn check_order(values: Vec<(String, i64)>, desc: bool) -> bool {
    values.windows(2).all(|p| {
        let (a, aid) = (&p[0].0, p[0].1);
        let (b, bid) = (&p[1].0, p[1].1);

        if desc {
            a > b || (a == b && aid <= bid)
        } else {
            a < b || (a == b && aid <= bid)
        }
    })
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
        ("Lig ASC", SortField::League, false, 0),
        ("Lig DESC", SortField::League, true, 0),
        ("Ev sahibi ASC", SortField::HomeTeam, false, 1),
        ("Ev sahibi DESC", SortField::HomeTeam, true, 1),
        ("Deplasman ASC", SortField::AwayTeam, false, 2),
        ("Deplasman DESC", SortField::AwayTeam, true, 2),
    ];

    let mut passed = 0;

    println!("========== KARARLI SIRALAMA ==========");

    for (name, field, desc, key_type) in tests {
        let direction = if desc {
            SortDirection::Desc
        } else {
            SortDirection::Asc
        };

        let result = query_matches(&conn, &filter, field, direction, 1000, 0)?;

        let values: Vec<(String, i64)> = result
            .matches
            .iter()
            .map(|m| {
                let key = match key_type {
                    0 => m.league.clone(),
                    1 => m.home_team.clone(),
                    _ => m.away_team.clone(),
                };
                (key, m.id)
            })
            .collect();

        let ok = result.total == 71628 && check_order(values, desc);

        println!("{}: {}", name, if ok { "OK" } else { "HATA" });

        if ok {
            passed += 1;
        }
    }

    println!("\nBasarili: {}/6", passed);

    if passed != 6 {
        return Err("Kararli siralama testi basarisiz.".into());
    }

    println!("CANDIDATE STABLE SORT TEST BASARILI");

    Ok(())
}
