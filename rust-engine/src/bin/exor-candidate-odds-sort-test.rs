use exor_engine::query::{query_matches, MatchFilter, OddsFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn date_key(value: &str) -> String {
    if value.len() == 10 && value.as_bytes()[4] == b'-' {
        value.to_string()
    } else if value.len() == 10 && value.as_bytes()[2] == b'/' {
        format!("{}-{}-{}", &value[6..10], &value[3..5], &value[0..2])
    } else {
        panic!("Beklenmeyen tarih: {}", value);
    }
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

    println!("========== ORAN + TARIH SIRALAMA ==========");

    let asc = query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 1000, 0)?;

    let desc = query_matches(
        &conn,
        &filter,
        SortField::Date,
        SortDirection::Desc,
        1000,
        0,
    )?;

    let asc_ok = asc.total == 71628
        && asc
            .matches
            .windows(2)
            .all(|p| (date_key(&p[0].date), p[0].id) <= (date_key(&p[1].date), p[1].id));

    let desc_ok = desc.total == 71628
        && desc.matches.windows(2).all(|p| {
            let a = (date_key(&p[0].date), p[0].id);
            let b = (date_key(&p[1].date), p[1].id);
            a.0 > b.0 || (a.0 == b.0 && a.1 <= b.1)
        });

    println!(
        "ASC oran sorgusu: {} | Toplam: {}",
        if asc_ok { "OK" } else { "HATA" },
        asc.total
    );

    println!(
        "DESC oran sorgusu: {} | Toplam: {}",
        if desc_ok { "OK" } else { "HATA" },
        desc.total
    );

    println!("\n========== ORAN + TARIH FILTRESI ==========");

    let dated_filter = MatchFilter {
        date_from: Some("2025-01-01".into()),
        date_to: Some("2025-07-11".into()),
        odds: filter.odds.clone(),
        ..Default::default()
    };

    let dated = query_matches(
        &conn,
        &dated_filter,
        SortField::Date,
        SortDirection::Asc,
        1000,
        0,
    )?;

    let dated_ok = dated.total == 7895
        && dated.matches.iter().all(|m| {
            let d = date_key(&m.date);
            d.as_str() >= "2025-01-01" && d.as_str() <= "2025-07-11"
        });

    println!(
        "Tarih + oran: {} | Toplam: {} | Getirilen: {}",
        if dated_ok { "OK" } else { "HATA" },
        dated.total,
        dated.matches.len()
    );

    println!("\n========== ORANLI SAYFALAMA ==========");

    let page1 = query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 100, 0)?;

    let page2 = query_matches(
        &conn,
        &filter,
        SortField::Date,
        SortDirection::Asc,
        100,
        100,
    )?;

    let mut ids = std::collections::HashSet::new();
    let unique = page1
        .matches
        .iter()
        .chain(page2.matches.iter())
        .all(|m| ids.insert(m.id));

    let boundary_ok = match (page1.matches.last(), page2.matches.first()) {
        (Some(a), Some(b)) => (date_key(&a.date), a.id) < (date_key(&b.date), b.id),
        _ => false,
    };

    let paging_ok = page1.total == 71628
        && page2.total == 71628
        && page1.matches.len() == 100
        && page2.matches.len() == 100
        && unique
        && boundary_ok;

    println!(
        "Oranli sayfalama: {} | Sayfa1: {} | Sayfa2: {} | Tekil: {}",
        if paging_ok { "OK" } else { "HATA" },
        page1.matches.len(),
        page2.matches.len(),
        unique
    );

    let passed = [asc_ok, desc_ok, dated_ok, paging_ok]
        .iter()
        .filter(|&&x| x)
        .count();

    println!("\n========== SONUC ==========");
    println!("Basarili: {}/4", passed);

    if passed != 4 {
        return Err("Oran + tarih sorgu testleri basarisiz.".into());
    }

    println!("CANDIDATE ODDS SORT TEST BASARILI");
    Ok(())
}
