use rusqlite::functions::FunctionFlags;
use rusqlite::types::Value;
use rusqlite::{params_from_iter, Connection};
use std::error::Error;
use std::io;
use std::time::Instant;

const DATE_KEY: &str = "CASE
        WHEN match_date GLOB '????-??-??'
            THEN match_date
        WHEN match_date GLOB '??/??/????'
            THEN substr(match_date, 7, 4) || '-' ||
                 substr(match_date, 4, 2) || '-' ||
                 substr(match_date, 1, 2)
        ELSE NULL
     END";

#[derive(Debug, Default, Clone)]
pub struct OddsFilter {
    pub ordinal: usize,
    pub min: Option<f64>,
    pub max: Option<f64>,
}

#[derive(Debug, Default, Clone)]
pub struct MatchFilter {
    pub date_from: Option<String>,
    pub date_to: Option<String>,
    pub league: Option<String>,
    pub home_team: Option<String>,
    pub away_team: Option<String>,
    pub team: Option<String>,
    pub score: Option<String>,
    pub ht_score: Option<String>,
    pub odds: Option<OddsFilter>,
    /// Exact archive-column filters. Values support text contains and numeric operators.
    pub column_filters: Vec<(String, String)>,
    /// Candidate market name from the source CSV header.
    pub candidate_market: Option<String>,
    /// Legacy missing-odds rule: any available primary-market cell is blank or <= 1.
    pub missing_odds_only: bool,
}

#[derive(Debug, Clone, Copy)]
pub enum SortField {
    Date,
    League,
    HomeTeam,
    AwayTeam,
}

impl SortField {
    fn sql_name(self) -> &'static str {
        match self {
            Self::Date => "match_date",
            Self::League => "COALESCE(league, '')",
            Self::HomeTeam => "COALESCE(home_team, '')",
            Self::AwayTeam => "COALESCE(away_team, '')",
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub enum SortDirection {
    Asc,
    Desc,
}

impl SortDirection {
    fn sql_name(self) -> &'static str {
        match self {
            Self::Asc => "ASC",
            Self::Desc => "DESC",
        }
    }
}

#[derive(Debug, Clone)]
pub struct MatchRecord {
    pub id: i64,
    pub date: String,
    pub time: String,
    pub league: String,
    pub home_team: String,
    pub away_team: String,
    pub match_name: String,
    pub ht_score: String,
    pub score: String,
    pub match_status: String,
    pub external_match_id: String,
    pub iddaa_code: String,
    pub source_url: String,
    pub archive_status: String,
    pub matched_odds: Option<f64>,
}

#[derive(Debug)]
pub struct QueryResult {
    pub total: i64,
    pub limit: usize,
    pub offset: usize,
    pub elapsed_ms: u128,
    pub matches: Vec<MatchRecord>,
}

fn parse_js_float(input: &str) -> Option<f64> {
    let normalized = input.trim_start().replacen(',', ".", 1);
    let bytes = normalized.as_bytes();
    let mut index = 0;

    if matches!(bytes.first(), Some(&b'+') | Some(&b'-')) {
        index += 1;
    }

    let mut digits = 0;
    while index < bytes.len() && bytes[index].is_ascii_digit() {
        digits += 1;
        index += 1;
    }

    if index < bytes.len() && bytes[index] == b'.' {
        index += 1;
        while index < bytes.len() && bytes[index].is_ascii_digit() {
            digits += 1;
            index += 1;
        }
    }

    if digits == 0 {
        return None;
    }

    let number_end = index;
    if index < bytes.len() && matches!(bytes[index], b'e' | b'E') {
        index += 1;
        if index < bytes.len() && matches!(bytes[index], b'+' | b'-') {
            index += 1;
        }
        let exponent_start = index;
        while index < bytes.len() && bytes[index].is_ascii_digit() {
            index += 1;
        }
        if exponent_start == index {
            index = number_end;
        }
    }

    normalized[..index]
        .parse::<f64>()
        .ok()
        .filter(|value| value.is_finite())
}

fn punctuation_sort_rank(character: char) -> u32 {
    match character {
        '_' => 0,
        '-' => 1,
        ',' => 2,
        ';' => 3,
        ':' => 4,
        '!' => 5,
        '?' => 6,
        '.' => 7,
        c if c as u32 == 39 => 8,
        '"' => 9,
        '(' => 10,
        ')' => 11,
        '[' => 12,
        ']' => 13,
        '{' => 14,
        '}' => 15,
        '@' => 16,
        '*' => 17,
        '/' => 18,
        c if c as u32 == 92 => 19,
        '&' => 20,
        '#' => 21,
        '%' => 22,
        c if c as u32 == 96 => 23,
        '^' => 24,
        '+' => 25,
        '<' => 26,
        '=' => 27,
        '>' => 28,
        '|' => 29,
        '~' => 30,
        '$' => 31,
        _ => 31,
    }
}

fn tr_collation_key(input: &str) -> Vec<u32> {
    let mut key = Vec::with_capacity(input.chars().count());

    let mut chars = input.chars().peekable();
    while let Some(character) = chars.next() {
        if character.is_ascii_digit() {
            let mut digits = String::new();
            digits.push(character);
            while chars.peek().is_some_and(|next| next.is_ascii_digit()) {
                digits.push(chars.next().expect("peeked digit must exist"));
            }

            let significant = digits.trim_start_matches('0');
            let significant = if significant.is_empty() {
                "0"
            } else {
                significant
            };
            key.push(0);
            key.push(significant.len().min(u32::MAX as usize) as u32);
            key.extend(significant.bytes().map(|digit| u32::from(digit - b'0') + 1));
            continue;
        }

        let weight = match character {
            'a' | 'A' | 'á' | 'à' | 'â' | 'ä' | 'ã' | 'Á' | 'À' | 'Â' | 'Ä' | 'Ã' => 101,
            'b' | 'B' => 102,
            'c' | 'C' => 103,
            'ç' | 'Ç' => 104,
            'd' | 'D' => 105,
            'e' | 'E' | 'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 106,
            'f' | 'F' => 107,
            'g' | 'G' => 108,
            'ğ' | 'Ğ' => 109,
            'h' | 'H' => 110,
            'ı' | 'I' => 111,
            'i' | 'İ' => 112,
            'j' | 'J' => 113,
            'k' | 'K' => 114,
            'l' | 'L' => 115,
            'm' | 'M' => 116,
            'n' | 'N' => 117,
            'o' | 'O' | 'ó' | 'ò' | 'ô' | 'õ' | 'Ó' | 'Ò' | 'Ô' | 'Õ' => 118,
            'ö' | 'Ö' => 119,
            'p' | 'P' => 120,
            'r' | 'R' => 121,
            's' | 'S' => 122,
            'ş' | 'Ş' => 123,
            't' | 'T' => 124,
            'u' | 'U' => 125,
            'ü' | 'Ü' => 126,
            'v' | 'V' => 127,
            'y' | 'Y' => 128,
            'z' | 'Z' => 129,
            ' ' | '\t' | '\n' | '\r' => 1,
            punctuation if punctuation.is_ascii_punctuation() => {
                2 + punctuation_sort_rank(punctuation)
            }
            other => 1000 + other as u32,
        };
        key.push(weight);
    }

    key
}

fn fts_phrase(value: &str) -> String {
    format!("\"{}\"", value.replace('"', "\"\""))
}

fn validate_odds_filter(filter: &OddsFilter) -> Result<(), Box<dyn Error>> {
    if filter.ordinal > 255 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Oran sütunu 0-255 aralığında olmalıdır.",
        )
        .into());
    }
    if filter.min.is_none() && filter.max.is_none() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "En az bir oran sınırı girilmelidir.",
        )
        .into());
    }
    for bound in [filter.min, filter.max].into_iter().flatten() {
        if !bound.is_finite() || bound <= 0.0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Oran sınırları sonlu ve sıfırdan büyük olmalıdır.",
            )
            .into());
        }
    }
    if let (Some(min), Some(max)) = (filter.min, filter.max) {
        if min > max {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Minimum oran maksimum orandan büyük olamaz.",
            )
            .into());
        }
    }
    Ok(())
}

pub fn register_query_functions(conn: &Connection) -> rusqlite::Result<()> {
    conn.create_collation("EXOR_TR_V2", |left, right| {
        tr_collation_key(left).cmp(&tr_collation_key(right))
    })?;
    conn.create_scalar_function(
        "exor_js_parse_float",
        1,
        FunctionFlags::SQLITE_DETERMINISTIC,
        |context| {
            let value: Option<String> = context.get(0)?;
            Ok(value.and_then(|text| parse_js_float(&text)))
        },
    )?;
    conn.create_scalar_function(
        "exor_tr_lower",
        1,
        FunctionFlags::SQLITE_DETERMINISTIC,
        |context| {
            let value: Option<String> = context.get(0)?;
            Ok(value.map(|text| crate::tr_lower(&text)).unwrap_or_default())
        },
    )?;
    conn.create_scalar_function(
        "exor_score_normalize",
        1,
        FunctionFlags::SQLITE_DETERMINISTIC,
        |context| {
            let value: Option<String> = context.get(0)?;
            Ok(value
                .map(|text| crate::score_normalize(&text))
                .unwrap_or_default())
        },
    )?;
    Ok(())
}

fn is_score_literal(value: &str) -> bool {
    let normalized = value.trim();
    let separator = if normalized.contains('-') {
        '-'
    } else if normalized.contains(':') {
        ':'
    } else {
        return false;
    };
    let Some((home, away)) = normalized.split_once(separator) else {
        return false;
    };
    !home.trim().is_empty()
        && !away.trim().is_empty()
        && home.trim().len() <= 2
        && away.trim().len() <= 2
        && home.trim().bytes().all(|byte| byte.is_ascii_digit())
        && away.trim().bytes().all(|byte| byte.is_ascii_digit())
}

fn add_column_value_filter(
    conditions: &mut Vec<String>,
    values: &mut Vec<Value>,
    expression: &str,
    value: &str,
) {
    let mut numeric_filter = None;
    for operator in [">=", "<=", ">", "<", "="] {
        if let Some(number_text) = value.strip_prefix(operator) {
            if let Ok(number) = number_text.trim().replace(',', ".").parse::<f64>() {
                if number.is_finite() {
                    numeric_filter = Some((operator, number));
                }
                break;
            }
        }
    }
    if let Some((operator, number)) = numeric_filter {
        conditions.push(format!(
            "TRIM(COALESCE({expression}, '')) <> '' AND CAST(REPLACE(TRIM(COALESCE({expression}, '')), ',', '.') AS REAL) {operator} ?"
        ));
        values.push(Value::Real(number));
    } else {
        conditions.push(format!(
            "instr(exor_tr_lower(COALESCE({expression}, '')), ?) > 0"
        ));
        values.push(Value::Text(crate::tr_lower(value)));
    }
}

pub fn query_matches(
    conn: &Connection,
    filter: &MatchFilter,
    sort: SortField,
    direction: SortDirection,
    limit: usize,
    offset: usize,
) -> Result<QueryResult, Box<dyn Error>> {
    register_query_functions(conn)?;

    let has_fts_index: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'matches_fts')",
        [],
        |row| row.get(0),
    )?;
    let has_score_norm: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('matches') WHERE name = 'score_norm')",
        [],
        |row| row.get(0),
    )?;
    let has_ht_score_norm: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('matches') WHERE name = 'ht_score_norm')",
        [],
        |row| row.get(0),
    )?;

    let started = Instant::now();
    let mut conditions: Vec<String> = Vec::new();
    let mut values: Vec<Value> = Vec::new();

    if let Some(value) = filter.date_from.as_deref() {
        conditions.push("COALESCE(match_date, '') >= ?".to_string());
        values.push(Value::Text(value.to_string()));
    }
    if let Some(value) = filter.date_to.as_deref() {
        conditions.push("COALESCE(match_date, '') <= ?".to_string());
        values.push(Value::Text(value.to_string()));
    }
    if let Some(value) = filter.league.as_deref() {
        let normalized = crate::tr_lower(value);
        if has_fts_index && normalized.chars().count() >= 3 {
            conditions.push(
                "matches.id IN (SELECT rowid FROM matches_fts WHERE league MATCH ?)".to_string(),
            );
            values.push(Value::Text(fts_phrase(&normalized)));
        } else {
            conditions.push("instr(exor_tr_lower(COALESCE(league, '')), ?) > 0".to_string());
            values.push(Value::Text(normalized));
        }
    }
    if let Some(value) = filter.home_team.as_deref() {
        let normalized = crate::tr_lower(value);
        if has_fts_index && normalized.chars().count() >= 3 {
            conditions.push(
                "matches.id IN (SELECT rowid FROM matches_fts WHERE home_team MATCH ?)".to_string(),
            );
            values.push(Value::Text(fts_phrase(&normalized)));
        } else {
            conditions.push("instr(exor_tr_lower(COALESCE(home_team, '')), ?) > 0".to_string());
            values.push(Value::Text(normalized));
        }
    }
    if let Some(value) = filter.away_team.as_deref() {
        let normalized = crate::tr_lower(value);
        if has_fts_index && normalized.chars().count() >= 3 {
            conditions.push(
                "matches.id IN (SELECT rowid FROM matches_fts WHERE away_team MATCH ?)".to_string(),
            );
            values.push(Value::Text(fts_phrase(&normalized)));
        } else {
            conditions.push("instr(exor_tr_lower(COALESCE(away_team, '')), ?) > 0".to_string());
            values.push(Value::Text(normalized));
        }
    }
    if let Some(value) = filter.team.as_deref() {
        let normalized = crate::tr_lower(value);
        if has_fts_index && normalized.chars().count() >= 3 {
            let phrase = fts_phrase(&normalized);
            conditions.push(
                "(matches.id IN (SELECT rowid FROM matches_fts WHERE home_team MATCH ?)
                  OR matches.id IN (SELECT rowid FROM matches_fts WHERE away_team MATCH ?))"
                    .to_string(),
            );
            values.push(Value::Text(phrase.clone()));
            values.push(Value::Text(phrase));
        } else {
            conditions.push(
                "(instr(exor_tr_lower(COALESCE(home_team, '')), ?) > 0
                  OR instr(exor_tr_lower(COALESCE(away_team, '')), ?) > 0)"
                    .to_string(),
            );
            values.push(Value::Text(normalized.clone()));
            values.push(Value::Text(normalized));
        }
    }
    if let Some(value) = filter.score.as_deref() {
        if has_score_norm {
            conditions.push("score_norm = ?".to_string());
        } else {
            conditions.push("exor_score_normalize(COALESCE(score, '')) = ?".to_string());
        }
        values.push(Value::Text(crate::score_normalize(value)));
    }
    if let Some(value) = filter.ht_score.as_deref() {
        if has_ht_score_norm {
            conditions.push("ht_score_norm = ?".to_string());
        } else {
            conditions.push("exor_score_normalize(COALESCE(ht_score, '')) = ?".to_string());
        }
        values.push(Value::Text(crate::score_normalize(value)));
    }

    if !filter.column_filters.is_empty() {
        for (column, raw_value) in &filter.column_filters {
            let value = raw_value.trim();
            if value.is_empty() {
                continue;
            }

            let metadata_column = match column.as_str() {
                "Tarih" => Some("match_date"),
                "Saat" => Some("match_time"),
                "Lig/Sezon" => Some("league"),
                "Ev Sahibi" => Some("home_team"),
                "Deplasman" => Some("away_team"),
                "Maç" => Some("match_name"),
                "İY Skor" => Some("ht_score"),
                "Skor" => Some("score"),
                "Maç Durumu" => Some("match_status"),
                "Maç ID" => Some("external_match_id"),
                "İddaa Kodu" => Some("iddaa_code"),
                "Kaynak URL" => Some("source_url"),
                "Arşiv Sayfa Durumu" => Some("archive_status"),
                _ => None,
            };

            let market_ordinal: Option<i64> = if metadata_column.is_none() {
                conn.query_row(
                    "SELECT ordinal FROM market_columns WHERE name = ?1",
                    [column],
                    |row| row.get(0),
                )
                .ok()
            } else {
                None
            };

            if let Some(name) = metadata_column {
                let identifier = format!("\"{name}\"");
                if (column == "Skor" || column == "İY Skor") && is_score_literal(value) {
                    let normalized = crate::score_normalize(value);
                    conditions.push(format!(
                        "exor_score_normalize(COALESCE({identifier}, '')) = ?"
                    ));
                    values.push(Value::Text(normalized));
                    continue;
                }
                add_column_value_filter(&mut conditions, &mut values, &identifier, value);
            } else if let Some(ordinal) = market_ordinal {
                if !(0..=999).contains(&ordinal) {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidInput,
                        format!("Market kolonu desteklenen aralığın dışında: {column}"),
                    )
                    .into());
                }
                let market_col = format!("\"c{:03}\"", ordinal);
                let expression =
                    format!("(SELECT {market_col} FROM match_odds WHERE match_id = matches.id)");
                add_column_value_filter(&mut conditions, &mut values, &expression, value);
            } else {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidInput,
                    format!("Arşiv kolonu Rust veritabanında bulunamadı: {column}"),
                )
                .into());
            }
        }
    }

    if filter.missing_odds_only {
        let missing_groups: [&[&str]; 3] = [
            &["Maç Sonucu | 1", "Maç Sonucu | X", "Maç Sonucu | 2"],
            &["2,5 Alt/Üst | Alt", "2,5 Alt/Üst | Üst"],
            &["Karşılıklı Gol | Var", "Karşılıklı Gol | Yok"],
        ];
        let mut checks = Vec::new();
        for group in missing_groups {
            for market_name in group {
                let ordinal: Option<i64> = conn
                    .query_row(
                        "SELECT ordinal FROM market_columns WHERE name = ?1",
                        [market_name],
                        |row| row.get(0),
                    )
                    .ok();
                if let Some(ordinal) = ordinal {
                    if (0..=999).contains(&ordinal) {
                        let market_col = format!("\"c{:03}\"", ordinal);
                        let expression = format!(
                            "TRIM(COALESCE((SELECT {market_col} FROM match_odds WHERE match_id = matches.id), ''))"
                        );
                        checks.push(format!(
                            "({expression} = '' OR CAST(REPLACE({expression}, ',', '.') AS REAL) <= 1)"
                        ));
                    }
                }
            }
        }
        if !checks.is_empty() {
            conditions.push(format!("({})", checks.join(" OR ")));
        }
    }

    if let Some(market_name) = filter.candidate_market.as_deref() {
        let ordinal: i64 = conn
            .query_row(
                "SELECT ordinal FROM market_columns WHERE name = ?1",
                [market_name],
                |row| row.get(0),
            )
            .map_err(|_| {
                io::Error::new(
                    io::ErrorKind::InvalidInput,
                    format!("Aday sorgusu için market kolonu bulunamadı: {market_name}"),
                )
            })?;
        if !(0..=999).contains(&ordinal) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Aday market kolonu desteklenen aralığın dışında.",
            )
            .into());
        }
        let market_col = format!("\"c{:03}\"", ordinal);
        conditions.push("TRIM(COALESCE(match_date, '')) <> ''".to_string());
        conditions.push("TRIM(COALESCE(score, '')) <> ''".to_string());
        conditions.push(format!(
            "TRIM(COALESCE((SELECT {market_col} FROM match_odds WHERE match_id = matches.id), '')) <> ''"
        ));
    }

    let join_sql = if let Some(odds) = filter.odds.as_ref() {
        validate_odds_filter(odds)?;
        conditions.push("ov.ordinal = ?".to_string());
        values.push(Value::Integer(odds.ordinal as i64));

        if let Some(min) = odds.min {
            conditions.push("ov.value >= ?".to_string());
            values.push(Value::Real(min));
        }
        if let Some(max) = odds.max {
            conditions.push("ov.value <= ?".to_string());
            values.push(Value::Real(max));
        }

        if matches!(sort, SortField::Date) {
            conditions.push("ov.match_id = matches.id".to_string());
            // Keep matches as the outer loop, without requiring an optional index.
            " CROSS JOIN odds_values ov"
        } else {
            " JOIN odds_values ov ON ov.match_id = matches.id"
        }
    } else {
        ""
    };

    let where_sql = if conditions.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", conditions.join(" AND "))
    };
    let from_sql = format!("matches{join_sql}");
    let count_sql = format!("SELECT COUNT(*) FROM {from_sql}{where_sql}");

    let total: i64 = conn.query_row(&count_sql, params_from_iter(values.iter()), |row| {
        row.get(0)
    })?;

    let safe_limit = limit.clamp(1, 1000);
    let safe_offset = offset.min(i64::MAX as usize);
    let odds_select = if filter.odds.is_some() {
        "ov.value"
    } else {
        "NULL"
    };
    let order_sql = match sort {
        SortField::Date => format!(
            "COALESCE(({DATE_KEY}), match_date, '') COLLATE EXOR_TR_V2 {} , id ASC",
            direction.sql_name()
        ),
        _ => format!(
            "{} COLLATE EXOR_TR_V2 {} , id ASC",
            sort.sql_name(),
            direction.sql_name()
        ),
    };
    let sql = format!(
        "SELECT id, COALESCE(({DATE_KEY}), match_date), match_time, league,
                home_team, away_team, match_name, ht_score, score,
                match_status, external_match_id, iddaa_code, source_url,
                archive_status, {odds_select}
         FROM {from_sql}
         {where_sql}
         ORDER BY {order_sql}
         LIMIT ? OFFSET ?"
    );

    values.push(Value::Integer(safe_limit as i64));
    values.push(Value::Integer(safe_offset as i64));

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(values.iter()), |row| {
        Ok(MatchRecord {
            id: row.get(0)?,
            date: row.get::<_, Option<String>>(1)?.unwrap_or_default(),
            time: row.get::<_, Option<String>>(2)?.unwrap_or_default(),
            league: row.get::<_, Option<String>>(3)?.unwrap_or_default(),
            home_team: row.get::<_, Option<String>>(4)?.unwrap_or_default(),
            away_team: row.get::<_, Option<String>>(5)?.unwrap_or_default(),
            match_name: row.get::<_, Option<String>>(6)?.unwrap_or_default(),
            ht_score: row.get::<_, Option<String>>(7)?.unwrap_or_default(),
            score: row.get::<_, Option<String>>(8)?.unwrap_or_default(),
            match_status: row.get::<_, Option<String>>(9)?.unwrap_or_default(),
            external_match_id: row.get::<_, Option<String>>(10)?.unwrap_or_default(),
            iddaa_code: row.get::<_, Option<String>>(11)?.unwrap_or_default(),
            source_url: row.get::<_, Option<String>>(12)?.unwrap_or_default(),
            archive_status: row.get::<_, Option<String>>(13)?.unwrap_or_default(),
            matched_odds: row.get(14)?,
        })
    })?;

    let mut matches = Vec::new();
    for row in rows {
        matches.push(row?);
    }

    Ok(QueryResult {
        total,
        limit: safe_limit,
        offset: safe_offset,
        elapsed_ms: started.elapsed().as_millis(),
        matches,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_connection() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "
            CREATE TABLE matches (
                id INTEGER PRIMARY KEY, match_date TEXT, match_time TEXT,
                league TEXT, home_team TEXT, away_team TEXT, match_name TEXT,
                ht_score TEXT, score TEXT, match_status TEXT,
                external_match_id TEXT, iddaa_code TEXT, source_url TEXT,
                archive_status TEXT
            );
            CREATE TABLE market_columns (
                ordinal INTEGER PRIMARY KEY, source_ordinal INTEGER NOT NULL, name TEXT NOT NULL
            );
            INSERT INTO market_columns VALUES
                (0, 13, 'MS1'), (1, 14, 'MSX'),
                (2, 15, 'Maç Sonucu | 1'), (3, 16, 'Maç Sonucu | X'),
                (4, 17, 'Maç Sonucu | 2');
            CREATE TABLE match_odds (
                match_id INTEGER PRIMARY KEY, c000 TEXT, c001 TEXT, c002 TEXT, c003 TEXT, c004 TEXT
            );
            INSERT INTO match_odds VALUES
                (1, '2.10', '3.20', '2.10', '3.20', '3.50'),
                (2, '2.90', '', '2.90', '2.80', '3.10'),
                (3, '3.50', '2.80', '1.00', '2.80', '3.10');
            CREATE TABLE odds_values (
                match_id INTEGER NOT NULL, ordinal INTEGER NOT NULL, value REAL NOT NULL,
                PRIMARY KEY (match_id, ordinal)
            );
            INSERT INTO matches VALUES
                (1, '2025-01-01', '12:00', 'Lig A', 'Ev A', 'Dep A', 'Ev A - Dep A', '1-0', '2-0', 'FT', 'ext-1', 'code-1', 'https://source/1', 'complete'),
                (2, '2025-01-02', '13:00', 'Lig A', 'Ev B', 'Dep B', 'Ev B - Dep B', '0-0', '1-1', 'FT', 'ext-2', 'code-2', 'https://source/2', 'complete'),
                (3, '2025-01-03', '14:00', 'Lig B', 'Ev C', 'Dep C', 'Ev C - Dep C', '0-1', '0-2', 'FT', 'ext-3', 'code-3', 'https://source/3', 'complete');
            INSERT INTO odds_values VALUES
                (1, 0, 2.10), (2, 0, 2.90), (3, 0, 3.50);
            ",
        )
        .unwrap();
        conn
    }

    #[test]
    fn date_sorted_odds_query_works_without_optional_date_index() {
        let conn = test_connection();
        let filter = MatchFilter {
            odds: Some(OddsFilter {
                ordinal: 0,
                min: Some(2.0),
                max: Some(3.0),
            }),
            ..Default::default()
        };
        let result =
            query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 10, 0).unwrap();
        assert_eq!(result.total, 2);
        assert_eq!(
            result
                .matches
                .iter()
                .map(|item| item.id)
                .collect::<Vec<_>>(),
            vec![1, 2]
        );
    }

    #[test]
    fn date_range_and_odds_filters_are_combined() {
        let conn = test_connection();
        let filter = MatchFilter {
            date_from: Some("2025-01-02".into()),
            date_to: Some("2025-01-03".into()),
            odds: Some(OddsFilter {
                ordinal: 0,
                min: Some(2.0),
                max: Some(3.0),
            }),
            ..Default::default()
        };
        let result =
            query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 10, 0).unwrap();
        assert_eq!(result.total, 1);
        assert_eq!(result.matches[0].id, 2);
    }

    #[test]
    fn invalid_odds_ranges_are_rejected() {
        let conn = test_connection();
        let filter = MatchFilter {
            odds: Some(OddsFilter {
                ordinal: 0,
                min: Some(3.0),
                max: Some(2.0),
            }),
            ..Default::default()
        };
        assert!(query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 10, 0).is_err());
    }

    #[test]
    fn nullable_metadata_is_returned_as_empty_text() {
        let conn = test_connection();
        conn.execute("INSERT INTO matches (id) VALUES (4)", [])
            .unwrap();

        let result = query_matches(
            &conn,
            &MatchFilter::default(),
            SortField::Date,
            SortDirection::Asc,
            10,
            0,
        )
        .unwrap();

        let record = result.matches.iter().find(|item| item.id == 4).unwrap();
        assert_eq!(record.date, "");
        assert_eq!(record.time, "");
        assert_eq!(record.league, "");
        assert_eq!(record.home_team, "");
        assert_eq!(record.away_team, "");
        assert_eq!(record.match_name, "");
        assert_eq!(record.ht_score, "");
        assert_eq!(record.score, "");
        assert_eq!(record.match_status, "");
        assert_eq!(record.external_match_id, "");
        assert_eq!(record.iddaa_code, "");
        assert_eq!(record.source_url, "");
        assert_eq!(record.archive_status, "");
        assert_eq!(record.matched_odds, None);
    }

    #[test]
    fn page_limit_is_clamped_to_supported_range() {
        let conn = test_connection();
        let result = query_matches(
            &conn,
            &MatchFilter::default(),
            SortField::Date,
            SortDirection::Asc,
            0,
            0,
        )
        .unwrap();
        assert_eq!(result.limit, 1);
        assert_eq!(result.matches.len(), 1);
    }

    #[test]
    fn non_date_sort_with_odds_filter_returns_stable_order() {
        let conn = test_connection();
        let filter = MatchFilter {
            odds: Some(OddsFilter {
                ordinal: 0,
                min: Some(2.0),
                max: Some(4.0),
            }),
            ..Default::default()
        };

        let ascending =
            query_matches(&conn, &filter, SortField::League, SortDirection::Asc, 10, 0).unwrap();
        assert_eq!(ascending.total, 3);
        assert_eq!(
            ascending
                .matches
                .iter()
                .map(|item| item.id)
                .collect::<Vec<_>>(),
            vec![1, 2, 3]
        );

        let descending = query_matches(
            &conn,
            &filter,
            SortField::League,
            SortDirection::Desc,
            10,
            0,
        )
        .unwrap();
        assert_eq!(
            descending
                .matches
                .iter()
                .map(|item| item.id)
                .collect::<Vec<_>>(),
            vec![3, 1, 2]
        );
    }

    #[test]
    fn maximum_supported_odds_ordinal_is_valid_and_next_is_rejected() {
        let conn = test_connection();
        let valid = MatchFilter {
            odds: Some(OddsFilter {
                ordinal: 255,
                min: Some(1.0),
                max: None,
            }),
            ..Default::default()
        };
        let result =
            query_matches(&conn, &valid, SortField::Date, SortDirection::Asc, 10, 0).unwrap();
        assert_eq!(result.total, 0);

        let invalid = MatchFilter {
            odds: Some(OddsFilter {
                ordinal: 256,
                min: Some(1.0),
                max: None,
            }),
            ..Default::default()
        };
        assert!(
            query_matches(&conn, &invalid, SortField::Date, SortDirection::Asc, 10, 0,).is_err()
        );
    }

    #[test]
    fn odds_filter_rejects_non_finite_and_non_positive_bounds() {
        let conn = test_connection();
        for bound in [f64::NAN, f64::INFINITY, 0.0, -0.5] {
            let filter = MatchFilter {
                odds: Some(OddsFilter {
                    ordinal: 0,
                    min: Some(bound),
                    max: None,
                }),
                ..Default::default()
            };
            assert!(
                query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 10, 0,).is_err(),
                "bound {bound:?} must be rejected"
            );
        }
    }

    #[test]
    fn user_filter_text_is_bound_as_data_not_sql() {
        let conn = test_connection();
        let filter = MatchFilter {
            home_team: Some("' OR 1=1 --".to_string()),
            ..Default::default()
        };
        let result =
            query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 10, 0).unwrap();
        assert_eq!(result.total, 0);
        assert!(result.matches.is_empty());
    }
    #[test]
    fn league_and_team_filters_support_substring_and_home_away_union() {
        let conn = test_connection();
        conn.execute(
            "INSERT INTO matches VALUES
                (4, '2025-01-04', '15:00', 'Türkiye Süper Lig', 'Galatasaray', 'Takım D', 'Galatasaray - Takım D', '', '', '', '', '', '', ''),
                (5, '2025-01-05', '16:00', 'Türkiye 1. Lig', 'Takım E', 'Galatasaray', 'Takım E - Galatasaray', '', '', '', '', '', '', ''),
                (6, '2025-01-06', '17:00', 'İngiltere Premier Lig', 'Galatasaray', 'Galatasaray', 'Galatasaray - Galatasaray', '', '', '', '', '', '', '')",
            [],
        ).unwrap();

        let league = MatchFilter {
            league: Some("Türkiye".into()),
            ..Default::default()
        };
        let league_result =
            query_matches(&conn, &league, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
        assert_eq!(league_result.total, 2);

        let team = MatchFilter {
            team: Some("Galatasaray".into()),
            ..Default::default()
        };
        let team_result =
            query_matches(&conn, &team, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
        assert_eq!(team_result.total, 3);
        assert_eq!(
            team_result
                .matches
                .iter()
                .map(|item| item.id)
                .collect::<Vec<_>>(),
            vec![4, 5, 6]
        );
    }

    #[test]
    fn team_and_league_filters_match_turkish_dotted_and_dotless_i() {
        let conn = test_connection();
        conn.execute(
            "INSERT INTO matches VALUES
                (7, '2025-01-07', '18:00', 'İstanbul Lig', 'Iğdır FK', 'İzmirspor', 'Iğdır FK - İzmirspor', '', '', '', '', '', '', '')",
            [],
        )
        .unwrap();

        let league = MatchFilter {
            league: Some("istanbul".into()),
            ..Default::default()
        };
        let home = MatchFilter {
            home_team: Some("ığdır".into()),
            ..Default::default()
        };
        let away = MatchFilter {
            away_team: Some("izmir".into()),
            ..Default::default()
        };
        let team = MatchFilter {
            team: Some("İZMİR".into()),
            ..Default::default()
        };

        for filter in [&league, &home, &away, &team] {
            let result =
                query_matches(&conn, filter, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
            assert_eq!(result.total, 1);
            assert_eq!(result.matches[0].id, 7);
        }
    }

    #[test]
    fn full_time_and_half_time_score_filters_use_browser_normalization() {
        let conn = test_connection();
        let filter = MatchFilter {
            score: Some("2–0".into()),
            ht_score: Some("1 : 0".into()),
            ..Default::default()
        };

        let result =
            query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 20, 0).unwrap();

        assert_eq!(result.total, 1);
        assert_eq!(result.matches[0].id, 1);
    }

    #[test]
    fn mixed_source_date_formats_are_returned_as_iso_dates() {
        let conn = test_connection();
        conn.execute(
            "INSERT INTO matches VALUES
                (4, '04/01/2025', '15:00', 'Lig C', 'Ev D', 'Dep D', 'Ev D - Dep D', '', '', '', '', '', '', '')",
            [],
        ).unwrap();

        let result = query_matches(
            &conn,
            &MatchFilter::default(),
            SortField::Date,
            SortDirection::Asc,
            20,
            0,
        )
        .unwrap();
        let record = result.matches.iter().find(|item| item.id == 4).unwrap();
        assert_eq!(record.date, "2025-01-04");
    }
    #[test]
    fn date_sort_uses_natural_numeric_order_and_stable_ties() {
        let conn = test_connection();
        conn.execute("DELETE FROM matches", []).unwrap();
        conn.execute_batch(
            "INSERT INTO matches (id, match_date) VALUES
                (1, '2025-12-01'),
                (2, '2025-01-01'),
                (3, '2024-06-01'),
                (4, '2025-05-01'),
                (5, '');",
        )
        .unwrap();

        let ascending = query_matches(
            &conn,
            &MatchFilter::default(),
            SortField::Date,
            SortDirection::Asc,
            20,
            0,
        )
        .unwrap();
        assert_eq!(
            ascending
                .matches
                .iter()
                .map(|item| item.id)
                .collect::<Vec<_>>(),
            vec![5, 3, 2, 4, 1]
        );

        let descending = query_matches(
            &conn,
            &MatchFilter::default(),
            SortField::Date,
            SortDirection::Desc,
            20,
            0,
        )
        .unwrap();
        assert_eq!(
            descending
                .matches
                .iter()
                .map(|item| item.id)
                .collect::<Vec<_>>(),
            vec![1, 4, 2, 3, 5]
        );
    }

    #[test]
    fn date_sort_normalizes_mixed_iso_and_slash_formats_in_both_directions() {
        let conn = test_connection();
        conn.execute("DELETE FROM matches", []).unwrap();
        conn.execute_batch(
            "INSERT INTO matches (id, match_date) VALUES
                (1, '2025-12-01'),
                (2, '04/01/2025'),
                (3, '2025-01-01'),
                (4, '02/06/2025');",
        )
        .unwrap();

        let ascending = query_matches(
            &conn,
            &MatchFilter::default(),
            SortField::Date,
            SortDirection::Asc,
            20,
            0,
        )
        .unwrap();
        assert_eq!(
            ascending
                .matches
                .iter()
                .map(|item| item.id)
                .collect::<Vec<_>>(),
            vec![3, 2, 4, 1]
        );

        let descending = query_matches(
            &conn,
            &MatchFilter::default(),
            SortField::Date,
            SortDirection::Desc,
            20,
            0,
        )
        .unwrap();
        assert_eq!(
            descending
                .matches
                .iter()
                .map(|item| item.id)
                .collect::<Vec<_>>(),
            vec![1, 4, 2, 3]
        );
    }

    #[test]
    fn text_sort_matches_legacy_turkish_locale_order_and_stable_ties() {
        let conn = test_connection();
        conn.execute("DELETE FROM matches", []).unwrap();
        let names = [
            "İzmir",
            "Iğdır",
            "Ankara",
            "Çorum",
            "Bursa",
            "İstanbul",
            "Şanlıurfa",
            "Samsun",
            "Üsküdar",
            "Ödemiş",
            "Ağrı",
            "Zonguldak",
            "Isparta",
            "Adana",
            "Giresun",
            "Kütahya",
        ];
        for (index, name) in names.iter().enumerate() {
            conn.execute(
                "INSERT INTO matches (id, home_team) VALUES (?1, ?2)",
                rusqlite::params![index as i64 + 10, name],
            )
            .unwrap();
        }
        conn.execute(
            "INSERT INTO matches (id, home_team) VALUES (30, 'Adana')",
            [],
        )
        .unwrap();

        let ascending = query_matches(
            &conn,
            &MatchFilter::default(),
            SortField::HomeTeam,
            SortDirection::Asc,
            30,
            0,
        )
        .unwrap();
        let sorted_names = ascending
            .matches
            .iter()
            .map(|item| item.home_team.as_str())
            .collect::<Vec<_>>();
        assert_eq!(
            sorted_names,
            vec![
                "Adana",
                "Adana",
                "Ağrı",
                "Ankara",
                "Bursa",
                "Çorum",
                "Giresun",
                "Iğdır",
                "Isparta",
                "İstanbul",
                "İzmir",
                "Kütahya",
                "Ödemiş",
                "Samsun",
                "Şanlıurfa",
                "Üsküdar",
                "Zonguldak"
            ]
        );
        assert_eq!(
            ascending
                .matches
                .iter()
                .filter(|item| item.home_team == "Adana")
                .map(|item| item.id)
                .collect::<Vec<_>>(),
            vec![23, 30]
        );

        let descending = query_matches(
            &conn,
            &MatchFilter::default(),
            SortField::HomeTeam,
            SortDirection::Desc,
            30,
            0,
        )
        .unwrap();
        let descending_names = descending
            .matches
            .iter()
            .map(|item| item.home_team.as_str())
            .collect::<Vec<_>>();
        assert_eq!(
            descending_names,
            sorted_names.iter().rev().copied().collect::<Vec<_>>()
        );
    }

    #[test]
    fn date_filter_keeps_legacy_raw_string_comparison_semantics() {
        let conn = test_connection();
        conn.execute(
            "INSERT INTO matches (id, match_date) VALUES (4, '04/01/2025'), (5, '')",
            [],
        )
        .unwrap();

        let from = MatchFilter {
            date_from: Some("2025-01-01".into()),
            ..Default::default()
        };
        let from_result =
            query_matches(&conn, &from, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
        assert!(!from_result
            .matches
            .iter()
            .any(|item| item.id == 4 || item.id == 5));

        let to = MatchFilter {
            date_to: Some("2025-01-03".into()),
            ..Default::default()
        };
        let to_result =
            query_matches(&conn, &to, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
        assert!(to_result.matches.iter().any(|item| item.id == 5));
        assert!(to_result.matches.iter().any(|item| item.id == 4));
    }

    #[test]
    fn parse_float_matches_javascript_prefix_and_decimal_comma_behavior() {
        assert_eq!(parse_js_float("2025-01-01"), Some(2025.0));
        assert_eq!(parse_js_float("1,85 odds"), Some(1.85));
        assert_eq!(parse_js_float("  -2.5abc"), Some(-2.5));
        assert_eq!(parse_js_float("not numeric"), None);
        assert_eq!(parse_js_float("1e2tail"), Some(100.0));
        assert_eq!(parse_js_float("1e+tail"), Some(1.0));
    }

    #[test]
    fn numeric_text_sort_uses_natural_order_and_stable_ties() {
        let conn = test_connection();
        conn.execute("DELETE FROM matches", []).unwrap();
        conn.execute(
            "INSERT INTO matches (id, home_team) VALUES (1, '2A'), (2, '2')",
            [],
        )
        .unwrap();

        conn.execute(
            "INSERT INTO matches (id, home_team) VALUES
                (3, 'Takım 10'), (4, 'Takım 2'), (5, 'Takım 02')",
            [],
        )
        .unwrap();

        let result = query_matches(
            &conn,
            &MatchFilter::default(),
            SortField::HomeTeam,
            SortDirection::Asc,
            10,
            0,
        )
        .unwrap();
        assert_eq!(
            result
                .matches
                .iter()
                .map(|item| item.id)
                .collect::<Vec<_>>(),
            vec![2, 1, 4, 5, 3]
        );
    }

    #[test]
    fn trigram_fts_preserves_turkish_substring_and_team_or_semantics() {
        let conn = test_connection();
        conn.execute_batch(
            "CREATE VIRTUAL TABLE matches_fts USING fts5(
                league, home_team, away_team,
                tokenize='trigram case_sensitive 1'
             );
             INSERT INTO matches (id, league, home_team, away_team)
             VALUES (7, 'İstanbul Lig', 'Iğdır FK', 'İzmirspor');
             INSERT INTO matches_fts (rowid, league, home_team, away_team)
             VALUES (7, 'istanbul lig', 'ığdır fk', 'izmirspor');",
        )
        .unwrap();

        let cases = [
            (
                MatchFilter {
                    league: Some("İSTANBUL".into()),
                    ..Default::default()
                },
                7,
            ),
            (
                MatchFilter {
                    home_team: Some("IĞDIR".into()),
                    ..Default::default()
                },
                7,
            ),
            (
                MatchFilter {
                    away_team: Some("İZMİR".into()),
                    ..Default::default()
                },
                7,
            ),
            (
                MatchFilter {
                    team: Some("izmir".into()),
                    ..Default::default()
                },
                7,
            ),
            (
                MatchFilter {
                    home_team: Some("ığ".into()),
                    ..Default::default()
                },
                7,
            ),
        ];
        for (filter, expected_id) in cases {
            let result =
                query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
            assert_eq!(result.total, 1);
            assert_eq!(result.matches[0].id, expected_id);
        }
    }

    #[test]
    fn normalized_score_columns_are_used_when_available() {
        let conn = test_connection();
        conn.execute_batch(
            "ALTER TABLE matches ADD COLUMN score_norm TEXT NOT NULL DEFAULT '';
             ALTER TABLE matches ADD COLUMN ht_score_norm TEXT NOT NULL DEFAULT '';
             CREATE INDEX idx_test_score_norm ON matches(score_norm);
             CREATE INDEX idx_test_ht_score_norm ON matches(ht_score_norm);
             UPDATE matches SET score_norm = '2-0', ht_score_norm = '1-0' WHERE id = 1;",
        )
        .unwrap();

        let filter = MatchFilter {
            score: Some("2–0".into()),
            ht_score: Some("1 : 0".into()),
            ..Default::default()
        };
        let result =
            query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
        assert_eq!(result.total, 1);
        assert_eq!(result.matches[0].id, 1);
    }

    #[test]
    fn dynamic_archive_column_filter_supports_text_and_numeric_comparison() {
        let conn = test_connection();
        let filter = MatchFilter {
            column_filters: vec![
                ("Lig/Sezon".to_string(), "Lig A".to_string()),
                ("MS1".to_string(), ">= 2.5".to_string()),
            ],
            ..Default::default()
        };
        let result =
            query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
        assert_eq!(result.total, 1);
        assert_eq!(result.matches[0].id, 2);
    }

    #[test]
    fn score_column_uses_exact_normalized_match_only_for_score_literals() {
        let conn = test_connection();
        let exact = MatchFilter {
            column_filters: vec![("Skor".to_string(), "2-0".to_string())],
            ..Default::default()
        };
        let exact_result =
            query_matches(&conn, &exact, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
        assert_eq!(exact_result.total, 1);
        assert_eq!(exact_result.matches[0].id, 1);

        let text = MatchFilter {
            column_filters: vec![("Skor".to_string(), "2".to_string())],
            ..Default::default()
        };
        let text_result =
            query_matches(&conn, &text, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
        assert_eq!(text_result.total, 2);
    }

    #[test]
    fn dynamic_archive_column_filter_rejects_unknown_column() {
        let conn = test_connection();
        let filter = MatchFilter {
            column_filters: vec![("missing_column".to_string(), "x".to_string())],
            ..Default::default()
        };
        assert!(query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 20, 0).is_err());
    }

    #[test]
    fn missing_odds_filter_matches_any_available_primary_market_at_or_below_one() {
        let conn = test_connection();
        let filter = MatchFilter {
            missing_odds_only: true,
            ..Default::default()
        };
        let result =
            query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
        assert_eq!(result.total, 1);
        assert_eq!(result.matches[0].id, 3);
    }

    #[test]
    fn candidate_query_requires_score_and_at_least_one_odds_value() {
        let conn = test_connection();
        conn.execute("UPDATE matches SET score = '' WHERE id = 2", [])
            .unwrap();
        conn.execute("DELETE FROM odds_values WHERE match_id = 3", [])
            .unwrap();
        conn.execute("UPDATE match_odds SET c000 = '' WHERE match_id = 3", [])
            .unwrap();
        let filter = MatchFilter {
            candidate_market: Some("MS1".to_string()),
            ..Default::default()
        };
        let result =
            query_matches(&conn, &filter, SortField::Date, SortDirection::Asc, 20, 0).unwrap();
        assert_eq!(result.total, 1);
        assert_eq!(result.matches[0].id, 1);
    }
}
