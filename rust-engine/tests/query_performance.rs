use exor_engine::query::{query_matches, MatchFilter, OddsFilter, SortDirection, SortField};
use rusqlite::{params, Connection};

const MATCH_COUNT: i64 = 30_000;
const ODDS_PER_MATCH: i64 = 16;

fn synthetic_archive() -> Connection {
    let mut connection = Connection::open_in_memory().unwrap();
    connection
        .execute_batch(
            "
            CREATE TABLE matches (
                id INTEGER PRIMARY KEY,
                match_date TEXT,
                match_time TEXT,
                league TEXT,
                home_team TEXT,
                away_team TEXT,
                match_name TEXT,
                ht_score TEXT,
                score TEXT,
                match_status TEXT,
                external_match_id TEXT,
                iddaa_code TEXT,
                source_url TEXT,
                archive_status TEXT
            );
            CREATE TABLE odds_values (
                match_id INTEGER NOT NULL,
                ordinal INTEGER NOT NULL,
                value REAL NOT NULL,
                PRIMARY KEY (match_id, ordinal)
            );
            ",
        )
        .unwrap();

    {
        let transaction = connection.transaction().unwrap();
        {
            let mut match_insert = transaction
                .prepare(
                    "INSERT INTO matches (
                        id, match_date, match_time, league, home_team, away_team,
                        match_name, ht_score, score, match_status, external_match_id,
                        iddaa_code, source_url, archive_status
                    ) VALUES (?1, ?2, '12:00', ?3, ?4, ?5, ?6, ?7, ?8, 'FT', ?9, '', '', 'complete')",
                )
                .unwrap();
            let mut odds_insert = transaction
                .prepare(
                    "INSERT INTO odds_values (match_id, ordinal, value)
                     VALUES (?1, ?2, ?3)",
                )
                .unwrap();

            for id in 1..=MATCH_COUNT {
                let month = ((id - 1) / 28 % 12) + 1;
                let day = ((id - 1) % 28) + 1;
                let date = format!("2025-{month:02}-{day:02}");
                let league = if id % 2 == 0 {
                    "Türkiye Süper Lig"
                } else {
                    "İngiltere Premier Lig"
                };
                let home = if id % 10 == 0 {
                    "İstanbulspor".to_string()
                } else {
                    format!("Ev Sahibi {id}")
                };
                let away = if id % 13 == 0 {
                    "Iğdır FK".to_string()
                } else {
                    format!("Deplasman {id}")
                };
                let ht_score = if id % 2 == 0 { "1-0" } else { "0-0" };
                let score = if id % 3 == 0 { "2-0" } else { "1-1" };

                match_insert
                    .execute(params![
                        id,
                        date,
                        league,
                        home,
                        away,
                        format!("{home} - {away}"),
                        ht_score,
                        score,
                        format!("synthetic-{id}")
                    ])
                    .unwrap();

                for ordinal in 0..ODDS_PER_MATCH {
                    let cents = (id + ordinal * 7) % 250;
                    let value = 1.50 + cents as f64 / 100.0;
                    odds_insert.execute(params![id, ordinal, value]).unwrap();
                }
            }
        }
        transaction.commit().unwrap();
    }

    connection
        .execute_batch(
            "
            CREATE INDEX idx_matches_date ON matches(match_date);
            CREATE INDEX idx_matches_teams ON matches(home_team, away_team);
            CREATE INDEX idx_odds_values_lookup ON odds_values(ordinal, value, match_id);
            CREATE INDEX idx_odds_values_match ON odds_values(match_id, ordinal);
            ",
        )
        .unwrap();

    connection
}

#[test]
fn synthetic_archive_query_filters_scale_to_thirty_thousand_matches() {
    let connection = synthetic_archive();

    let league = query_matches(
        &connection,
        &MatchFilter {
            league: Some("süper".into()),
            ..Default::default()
        },
        SortField::Date,
        SortDirection::Asc,
        50,
        0,
    )
    .unwrap();
    assert_eq!(league.total, MATCH_COUNT / 2);
    assert!(
        league.elapsed_ms < 10_000,
        "league query took {} ms",
        league.elapsed_ms
    );

    let team = query_matches(
        &connection,
        &MatchFilter {
            team: Some("İSTANBUL".into()),
            ..Default::default()
        },
        SortField::Date,
        SortDirection::Asc,
        50,
        0,
    )
    .unwrap();
    assert_eq!(team.total, MATCH_COUNT / 10);
    assert!(
        team.elapsed_ms < 10_000,
        "team query took {} ms",
        team.elapsed_ms
    );

    let odds = query_matches(
        &connection,
        &MatchFilter {
            odds: Some(OddsFilter {
                ordinal: 7,
                min: Some(2.0),
                max: Some(2.5),
            }),
            ..Default::default()
        },
        SortField::Date,
        SortDirection::Asc,
        50,
        0,
    )
    .unwrap();
    assert!(odds.total > 0 && odds.total < MATCH_COUNT);
    assert!(
        odds.elapsed_ms < 10_000,
        "odds query took {} ms",
        odds.elapsed_ms
    );

    assert_eq!(league.matches.len(), 50);
    assert_eq!(team.matches.len(), 50);
    assert_eq!(odds.matches.len(), 50);
}
