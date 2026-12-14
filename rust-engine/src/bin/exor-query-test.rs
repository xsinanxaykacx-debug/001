use exor_engine::query::{query_matches, MatchFilter, SortDirection, SortField};
use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags("..\\dist\\exor.db", OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    println!("========== 1. TOPLAM KAYIT ==========");

    let all = query_matches(
        &conn,
        &MatchFilter::default(),
        SortField::Date,
        SortDirection::Asc,
        5,
        0,
    )?;

    println!("Toplam: {}", all.total);
    println!("Sayfa kaydı: {}", all.matches.len());
    println!("Süre: {} ms", all.elapsed_ms);

    println!("\n========== 2. TARIH FILTRESI ==========");

    let date_filter = MatchFilter {
        date_from: Some("2019-09-01".into()),
        date_to: Some("2019-09-01".into()),
        ..Default::default()
    };

    let dated = query_matches(
        &conn,
        &date_filter,
        SortField::Date,
        SortDirection::Asc,
        10,
        0,
    )?;

    println!("2019-09-01 kayıt sayısı: {}", dated.total);

    for m in &dated.matches {
        println!(
            "{} {} | {} | {} - {}",
            m.date, m.time, m.league, m.home_team, m.away_team
        );
    }

    println!("\n========== 3. SAYFALAMA ==========");

    let page1 = query_matches(
        &conn,
        &MatchFilter::default(),
        SortField::Date,
        SortDirection::Asc,
        5,
        0,
    )?;

    let page2 = query_matches(
        &conn,
        &MatchFilter::default(),
        SortField::Date,
        SortDirection::Asc,
        5,
        5,
    )?;

    let overlap = page1
        .matches
        .iter()
        .any(|a| page2.matches.iter().any(|b| a.id == b.id));

    println!("1. sayfa: {} kayıt", page1.matches.len());
    println!("2. sayfa: {} kayıt", page2.matches.len());
    println!("Yinelenen kayıt: {}", overlap);

    println!("\n========== 4. SIRALAMA ==========");

    let descending = query_matches(
        &conn,
        &MatchFilter::default(),
        SortField::Date,
        SortDirection::Desc,
        5,
        0,
    )?;

    for m in &descending.matches {
        println!("{} {} | {}", m.date, m.time, m.home_team);
    }

    println!("\n========== 5. LIG FILTRESI ==========");

    if let Some(first) = dated.matches.first() {
        let league_filter = MatchFilter {
            league: Some(first.league.clone()),
            ..Default::default()
        };

        let league_result = query_matches(
            &conn,
            &league_filter,
            SortField::Date,
            SortDirection::Asc,
            5,
            0,
        )?;

        println!("Lig: {}", first.league);
        println!("Toplam kayıt: {}", league_result.total);

        for m in &league_result.matches {
            println!("{} | {} - {}", m.date, m.home_team, m.away_team);
        }
    }

    println!("\n========== TEST SONU ==========");
    println!("Beklenen toplam: 227563");
    println!("Gerçek toplam: {}", all.total);
    println!(
        "Sayfalama kontrolü: {}",
        if overlap { "HATALI" } else { "OK" }
    );

    Ok(())
}
