use exor_engine::query::{query_matches, MatchFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn date_key(value: &str) -> String {
    if value.len() == 10 && value.as_bytes()[4] == b'-' {
        return value.to_string();
    }

    if value.len() == 10 && value.as_bytes()[2] == b'/' {
        return format!("{}-{}-{}", &value[6..10], &value[3..5], &value[0..2]);
    }

    panic!("Beklenmeyen tarih formati: {}", value);
}

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags(
        r"..\dist\exor-normalized-candidate.db",
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;

    let filter = MatchFilter::default();

    println!("========== TARIH SIRALAMA TESTI ==========");

    let asc = query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 1000, 0)?;

    let mut asc_ok = true;

    for pair in asc.matches.windows(2) {
        let a = (date_key(&pair[0].date), pair[0].id);
        let b = (date_key(&pair[1].date), pair[1].id);

        if a > b {
            asc_ok = false;
            println!("ASC HATA: {:?} > {:?}", a, b);
            break;
        }
    }

    println!(
        "ASC tarih + ID siralamasi: {} | Kayit: {}",
        if asc_ok { "OK" } else { "HATA" },
        asc.matches.len()
    );

    let desc = query_matches(
        &conn,
        &filter,
        SortField::Date,
        SortDirection::Desc,
        1000,
        0,
    )?;

    let mut desc_ok = true;

    for pair in desc.matches.windows(2) {
        let a = (date_key(&pair[0].date), pair[0].id);
        let b = (date_key(&pair[1].date), pair[1].id);

        if a.0 < b.0 || (a.0 == b.0 && a.1 > b.1) {
            desc_ok = false;
            println!("DESC HATA: {:?} -> {:?}", a, b);
            break;
        }
    }

    println!(
        "DESC tarih + ID siralamasi: {} | Kayit: {}",
        if desc_ok { "OK" } else { "HATA" },
        desc.matches.len()
    );

    println!("\n========== SAYFALAMA TESTI ==========");

    let page1 = query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 100, 0)?;

    let page2 = query_matches(
        &conn,
        &filter,
        SortField::Date,
        SortDirection::Asc,
        100,
        100,
    )?;

    let mut pagination_ok =
        page1.total == page2.total && page1.matches.len() == 100 && page2.matches.len() == 100;

    if let (Some(last), Some(first)) = (page1.matches.last(), page2.matches.first()) {
        let a = (date_key(&last.date), last.id);
        let b = (date_key(&first.date), first.id);

        if a >= b {
            pagination_ok = false;
        }
    } else {
        pagination_ok = false;
    }

    let mut ids = std::collections::HashSet::new();

    for record in page1.matches.iter().chain(page2.matches.iter()) {
        if !ids.insert(record.id) {
            pagination_ok = false;
        }
    }

    println!(
        "Ilk iki sayfa: {} | Toplam: {} | Sayfa1: {} | Sayfa2: {}",
        if pagination_ok { "OK" } else { "HATA" },
        page1.total,
        page1.matches.len(),
        page2.matches.len()
    );

    println!("\n========== TARIH FILTRESI TESTI ==========");

    let date_filter = MatchFilter {
        date_from: Some("2024-01-01".to_string()),
        date_to: Some("2024-12-31".to_string()),
        ..Default::default()
    };

    let filtered = query_matches(
        &conn,
        &date_filter,
        SortField::Date,
        SortDirection::Asc,
        1000,
        0,
    )?;

    let mut date_filter_ok = true;

    for record in &filtered.matches {
        let key = date_key(&record.date);

        if key.as_str() < "2024-01-01" || key.as_str() > "2024-12-31" {
            date_filter_ok = false;
            break;
        }
    }

    println!(
        "2024 tarih araligi: {} | Toplam: {} | Getirilen: {}",
        if date_filter_ok { "OK" } else { "HATA" },
        filtered.total,
        filtered.matches.len()
    );

    let passed = [asc_ok, desc_ok, pagination_ok, date_filter_ok]
        .iter()
        .filter(|&&x| x)
        .count();

    println!("\n========== SONUC ==========");
    println!("Basarili: {}/4", passed);

    if passed != 4 {
        return Err("Siralama veya sayfalama testi basarisiz.".into());
    }

    println!("CANDIDATE SORT TEST BASARILI");

    Ok(())
}
