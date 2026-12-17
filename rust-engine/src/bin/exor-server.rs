use exor_engine::query::{query_matches, MatchFilter, OddsFilter, SortDirection, SortField};
use rusqlite::types::Value;
use rusqlite::{params_from_iter, Connection, OpenFlags};
use std::collections::HashMap;
use std::error::Error;
use std::io::{self, BufRead, BufReader, Write};
use std::net::{IpAddr, SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{mpsc, Arc, Mutex, RwLock};
use std::thread;
use std::time::Duration;

const DEFAULT_BIND: &str = "127.0.0.1:8001";
const MAX_REQUEST_LINE: usize = 8192;
const MAX_HEADER_BYTES: usize = 16384;
const ALLOWED_ORIGINS: [&str; 2] = ["http://localhost:8000", "http://127.0.0.1:8000"];

struct HttpResponse {
    status: u16,
    body: String,
    cors_origin: Option<String>,
}

impl HttpResponse {
    fn new(status: u16, body: String, cors_origin: Option<String>) -> Self {
        Self {
            status,
            body,
            cors_origin,
        }
    }

    fn json(status: u16, body: String, cors_origin: Option<String>) -> Self {
        Self::new(status, body, cors_origin)
    }
}

fn json_string(value: &str) -> String {
    let mut output = String::with_capacity(value.len() + 2);
    output.push('"');

    for character in value.chars() {
        match character {
            '"' => output.push_str("\\\""),
            '\\' => output.push_str("\\\\"),
            '\n' => output.push_str("\\n"),
            '\r' => output.push_str("\\r"),
            '\t' => output.push_str("\\t"),
            '\u{0008}' => output.push_str("\\b"),
            '\u{000c}' => output.push_str("\\f"),
            control if control <= '\u{001f}' => {
                output.push_str(&format!("\\u{:04x}", control as u32));
            }
            other => output.push(other),
        }
    }

    output.push('"');
    output
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

fn decode_component(input: &str) -> Result<String, String> {
    let source = input.as_bytes();
    let mut decoded = Vec::with_capacity(source.len());
    let mut index = 0;

    while index < source.len() {
        match source[index] {
            b'+' => {
                decoded.push(b' ');
                index += 1;
            }
            b'%' => {
                if index + 2 >= source.len() {
                    return Err("URL kodlaması eksik yüzde dizisi içeriyor.".to_string());
                }
                let high = hex_value(source[index + 1])
                    .ok_or_else(|| "URL kodlamasında geçersiz hex karakteri.".to_string())?;
                let low = hex_value(source[index + 2])
                    .ok_or_else(|| "URL kodlamasında geçersiz hex karakteri.".to_string())?;
                decoded.push((high << 4) | low);
                index += 3;
            }
            byte => {
                decoded.push(byte);
                index += 1;
            }
        }
    }

    String::from_utf8(decoded).map_err(|_| "URL parametresi geçerli UTF-8 değil.".to_string())
}

fn parse_query_parameters(target: &str) -> Result<HashMap<String, String>, String> {
    let Some((_, query)) = target.split_once('?') else {
        return Ok(HashMap::new());
    };

    let mut parameters = HashMap::new();

    for pair in query.split('&').filter(|part| !part.is_empty()) {
        let (raw_key, raw_value) = pair.split_once('=').unwrap_or((pair, ""));
        let key = decode_component(raw_key)?;
        let value = decode_component(raw_value)?;

        if key.is_empty() {
            return Err("Boş sorgu parametresi adı kullanılamaz.".to_string());
        }
        if parameters.insert(key.clone(), value).is_some() {
            return Err(format!("'{key}' parametresi birden fazla gönderildi."));
        }
    }

    Ok(parameters)
}

fn parse_optional_number<T>(
    parameters: &HashMap<String, String>,
    key: &str,
) -> Result<Option<T>, String>
where
    T: std::str::FromStr,
{
    parameters
        .get(key)
        .map(|value| {
            value
                .parse::<T>()
                .map_err(|_| format!("'{key}' parametresi geçerli bir sayı değil."))
        })
        .transpose()
}

fn parse_match_query(
    parameters: &HashMap<String, String>,
) -> Result<(MatchFilter, SortField, SortDirection, usize, usize), String> {
    let mut filter = MatchFilter {
        date_from: parameters.get("date_from").cloned(),
        date_to: parameters.get("date_to").cloned(),
        league: parameters.get("league").cloned(),
        home_team: parameters.get("home_team").cloned(),
        away_team: parameters.get("away_team").cloned(),
        team: parameters.get("team").cloned(),
        score: parameters.get("score").cloned(),
        ht_score: parameters.get("ht_score").cloned(),
        odds: None,
        column_filters: parameters
            .iter()
            .filter_map(|(key, value)| {
                key.strip_prefix("filter.")
                    .map(|column| (column.to_string(), value.clone()))
            })
            .collect(),
        candidate_market: parameters.get("candidate_market").cloned(),
        missing_odds_only: parameters
            .get("missing_odds_only")
            .is_some_and(|value| value == "1" || value.eq_ignore_ascii_case("true")),
    };

    let has_odds_parameter = ["odds_ordinal", "odds_min", "odds_max"]
        .iter()
        .any(|key| parameters.contains_key(*key));

    if has_odds_parameter {
        let ordinal = parameters
            .get("odds_ordinal")
            .ok_or_else(|| "Oran filtresi için odds_ordinal zorunludur.".to_string())?
            .parse::<usize>()
            .map_err(|_| "odds_ordinal geçerli bir tam sayı değil.".to_string())?;

        filter.odds = Some(OddsFilter {
            ordinal,
            min: parse_optional_number(parameters, "odds_min")?,
            max: parse_optional_number(parameters, "odds_max")?,
        });
    }

    let sort = match parameters.get("sort").map(String::as_str).unwrap_or("date") {
        "date" => SortField::Date,
        "league" => SortField::League,
        "home_team" => SortField::HomeTeam,
        "away_team" => SortField::AwayTeam,
        value => return Err(format!("Desteklenmeyen sıralama alanı: {value}")),
    };

    let direction = match parameters
        .get("direction")
        .map(String::as_str)
        .unwrap_or("asc")
    {
        "asc" => SortDirection::Asc,
        "desc" => SortDirection::Desc,
        value => return Err(format!("Desteklenmeyen sıralama yönü: {value}")),
    };

    let limit = parse_optional_number(parameters, "limit")?.unwrap_or(50usize);
    let offset = parse_optional_number(parameters, "offset")?.unwrap_or(0usize);

    Ok((filter, sort, direction, limit, offset))
}

fn error_response(status: u16, message: &str, origin: Option<String>) -> HttpResponse {
    HttpResponse::json(
        status,
        format!("{{\"error\":{}}}", json_string(message)),
        origin,
    )
}

fn import_metadata_json(connection: &Connection) -> Result<String, Box<dyn Error>> {
    let table_exists: bool = connection.query_row(
        "SELECT EXISTS(
            SELECT 1 FROM sqlite_master
            WHERE type = 'table' AND name = 'engine_metadata'
        )",
        [],
        |row| row.get(0),
    )?;
    if !table_exists {
        return Ok("null".to_string());
    }

    let mut statement = connection.prepare("SELECT key, value FROM engine_metadata")?;
    let rows = statement.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let metadata = rows.collect::<rusqlite::Result<HashMap<String, String>>>()?;

    let string_value = |key: &str| {
        metadata
            .get(key)
            .map(|value| json_string(value))
            .unwrap_or_else(|| "null".to_string())
    };
    let number_value = |key: &str| {
        metadata
            .get(key)
            .and_then(|value| value.parse::<u64>().ok())
            .map(|value| value.to_string())
            .unwrap_or_else(|| "null".to_string())
    };

    Ok(format!(
        "{{\"schema_version\":{},\"source_filename\":{},\"source_fingerprint_algorithm\":{},\"source_fingerprint\":{},\"source_size_bytes\":{},\"source_record_count\":{},\"imported_match_count\":{},\"imported_at_unix_seconds\":{}}}",
        number_value("schema_version"),
        string_value("source_filename"),
        string_value("source_fingerprint_algorithm"),
        string_value("source_fingerprint"),
        number_value("source_size_bytes"),
        number_value("source_record_count"),
        number_value("imported_match_count"),
        number_value("imported_at_unix_seconds")
    ))
}

fn archive_metadata(
    connection: &Connection,
    database_path: &str,
    origin: Option<String>,
) -> Result<HttpResponse, Box<dyn Error>> {
    let matches: i64 =
        connection.query_row("SELECT COUNT(*) FROM matches", [], |row| row.get(0))?;
    let markets: i64 =
        connection.query_row("SELECT COUNT(*) FROM market_columns", [], |row| row.get(0))?;
    let odds: i64 =
        connection.query_row("SELECT COUNT(*) FROM odds_values", [], |row| row.get(0))?;

    let (first_date, last_date): (Option<String>, Option<String>) = connection.query_row(
        "SELECT
            MIN(CASE
                WHEN match_date GLOB '????-??-??' THEN match_date
                WHEN match_date GLOB '??/??/????'
                THEN substr(match_date, 7, 4) || '-' ||
                     substr(match_date, 4, 2) || '-' ||
                     substr(match_date, 1, 2)
                ELSE NULL
            END),
            MAX(CASE
                WHEN match_date GLOB '????-??-??' THEN match_date
                WHEN match_date GLOB '??/??/????'
                THEN substr(match_date, 7, 4) || '-' ||
                     substr(match_date, 4, 2) || '-' ||
                     substr(match_date, 1, 2)
                ELSE NULL
            END)
         FROM matches",
        [],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;

    let import_metadata = import_metadata_json(connection)?;
    let body = format!(
        "{{\"database\":{},\"matches\":{},\"market_columns\":{},\"normalized_odds\":{},\"searchable_market_columns\":256,\"first_date\":{},\"last_date\":{},\"import_metadata\":{}}}",
        json_string(database_path),
        matches,
        markets,
        odds,
        first_date
            .as_deref()
            .map(json_string)
            .unwrap_or_else(|| "null".to_string()),
        last_date
            .as_deref()
            .map(json_string)
            .unwrap_or_else(|| "null".to_string()),
        import_metadata
    );

    Ok(HttpResponse::json(200, body, origin))
}

#[rustfmt::skip]
fn odds_explorer_frequency(
    connection: &Connection,
    parameters: &HashMap<String, String>,
    origin: Option<String>,
) -> Result<HttpResponse, String> {
    let ordinal = parameters
        .get("ordinal")
        .ok_or("ordinal zorunludur.")?
        .parse::<i64>()
        .map_err(|_| "ordinal geçersiz.")?;
    if !(0..256).contains(&ordinal) {
        return Err("Market ordinal aralık dışında.".into());
    }

    let exists: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM market_columns WHERE ordinal=?1)",
            [ordinal],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if !exists {
        return Err("Market bulunamadı.".into());
    }

    let mut statement = connection
        .prepare(
            "SELECT odds.value, COALESCE(matches.score,''), COUNT(*)
             FROM odds_values AS odds
             JOIN matches ON matches.id=odds.match_id
             WHERE odds.ordinal=?1 AND odds.value>1
             GROUP BY odds.value, matches.score
             ORDER BY odds.value",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([ordinal], |row| {
            Ok((
                row.get::<_, f64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })
        .map_err(|error| error.to_string())?;

    let mut items = Vec::new();
    for row in rows {
        let (odds, score, count) = row.map_err(|error| error.to_string())?;
        items.push(format!(
            "{{\"odds\":{odds:.8},\"score\":{},\"matches\":{count}}}",
            json_string(&score)
        ));
    }

    Ok(HttpResponse::json(
        200,
        format!("[{}]", items.join(",")),
        origin,
    ))
}

#[rustfmt::skip]
fn odds_explorer_sample(
    connection: &Connection,
    parameters: &HashMap<String, String>,
    origin: Option<String>,
) -> Result<HttpResponse, String> {
    let ordinal = parameters
        .get("ordinal")
        .ok_or("ordinal zorunludur.")?
        .parse::<i64>()
        .map_err(|_| "ordinal geçersiz.")?;
    let odds = parameters
        .get("odds")
        .ok_or("odds zorunludur.")?
        .replace(',', ".")
        .parse::<f64>()
        .map_err(|_| "odds geçersiz.")?;

    if !(0..256).contains(&ordinal) || !odds.is_finite() || odds <= 1.0 {
        return Err("Market veya oran değeri geçersiz.".into());
    }

    let mut statement = connection
        .prepare(
            "SELECT
                matches.id,
                COALESCE(matches.score,''),
                COALESCE(matches.ht_score,''),
                market_columns.ordinal,
                market_columns.name,
                odds_values.value
             FROM matches
             JOIN odds_values AS selected
                ON selected.match_id=matches.id
                AND selected.ordinal=?1
                AND ABS(selected.value-?2)<0.000001
             LEFT JOIN odds_values
                ON odds_values.match_id=matches.id
             LEFT JOIN market_columns
                ON market_columns.ordinal=odds_values.ordinal
             ORDER BY matches.id, odds_values.ordinal",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(rusqlite::params![ordinal, odds], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<i64>>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<f64>>(5)?,
            ))
        })
        .map_err(|error| error.to_string())?;

    let mut matches: Vec<(i64, String, String, Vec<String>)> = Vec::new();
    for row in rows {
        let (id, score, ht_score, market_ordinal, market_name, value) =
            row.map_err(|error| error.to_string())?;

        if matches.last().is_none_or(|item| item.0 != id) {
            matches.push((id, score, ht_score, Vec::new()));
        }

        if let (Some(ordinal), Some(name), Some(value)) =
            (market_ordinal, market_name, value)
        {
            matches.last_mut().unwrap().3.push(format!(
                "{{\"ordinal\":{ordinal},\"market\":{},\"value\":{value:.8}}}",
                json_string(&name)
            ));
        }
    }

    let total = matches.len();
    let items = matches
        .into_iter()
        .map(|(id, score, ht_score, odds)| {
            format!(
                "{{\"id\":{id},\"score\":{},\"ht_score\":{},\"odds\":[{}]}}",
                json_string(&score),
                json_string(&ht_score),
                odds.join(",")
            )
        })
        .collect::<Vec<_>>();

    Ok(HttpResponse::json(
        200,
        format!(
            "{{\"total\":{total},\"matches\":[{}]}}",
            items.join(",")
        ),
        origin,
    ))
}

fn market_list(
    connection: &Connection,
    origin: Option<String>,
) -> Result<HttpResponse, Box<dyn Error>> {
    let mut statement =
        connection.prepare("SELECT ordinal, name FROM market_columns ORDER BY ordinal")?;
    let rows = statement.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
    })?;

    let mut items = Vec::new();
    for row in rows {
        let (ordinal, name) = row?;
        items.push(format!(
            "{{\"ordinal\":{},\"name\":{},\"searchable\":{}}}",
            ordinal,
            json_string(&name),
            ordinal < 256
        ));
    }

    Ok(HttpResponse::json(
        200,
        format!("[{}]", items.join(",")),
        origin,
    ))
}

fn match_list(
    connection: &Connection,
    parameters: &HashMap<String, String>,
    origin: Option<String>,
) -> Result<HttpResponse, String> {
    let (filter, sort, direction, limit, offset) = parse_match_query(parameters)?;
    let result = query_matches(connection, &filter, sort, direction, limit, offset)
        .map_err(|error| error.to_string())?;

    let include_odds = parameters
        .get("include_odds")
        .is_some_and(|value| value == "1" || value.eq_ignore_ascii_case("true"));
    let mut odds_by_match: HashMap<i64, Vec<String>> = HashMap::new();

    if include_odds && !result.matches.is_empty() {
        let match_ids = result
            .matches
            .iter()
            .map(|item| item.id)
            .collect::<Vec<_>>();
        let placeholders = vec!["?"; match_ids.len()].join(",");
        let odds_sql = format!(
            "SELECT ov.match_id, ov.ordinal, mc.name, ov.value
             FROM odds_values ov
             JOIN market_columns mc ON mc.ordinal = ov.ordinal
             WHERE ov.match_id IN ({placeholders})
             ORDER BY ov.match_id, ov.ordinal"
        );
        let mut statement = connection
            .prepare(&odds_sql)
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map(params_from_iter(match_ids.iter()), |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, f64>(3)?,
                ))
            })
            .map_err(|error| error.to_string())?;

        for row in rows {
            let (match_id, ordinal, market, value) = row.map_err(|error| error.to_string())?;
            odds_by_match.entry(match_id).or_default().push(format!(
                "{{\"ordinal\":{ordinal},\"market\":{},\"value\":{value}}}",
                json_string(&market)
            ));
        }
    }

    let records = result
        .matches
        .iter()
        .map(|item| {
            let odds_json = if include_odds {
                format!(
                    ",\"odds\":[{}]",
                    odds_by_match
                        .get(&item.id)
                        .map(|odds| odds.join(","))
                        .unwrap_or_default()
                )
            } else {
                String::new()
            };
            format!(
                "{{\"id\":{},\"date\":{},\"time\":{},\"league\":{},\"home_team\":{},\"away_team\":{},\"match_name\":{},\"ht_score\":{},\"score\":{},\"match_status\":{},\"external_match_id\":{},\"iddaa_code\":{},\"source_url\":{},\"archive_status\":{},\"matched_odds\":{}{odds_json}}}",
                item.id,
                json_string(&item.date),
                json_string(&item.time),
                json_string(&item.league),
                json_string(&item.home_team),
                json_string(&item.away_team),
                json_string(&item.match_name),
                json_string(&item.ht_score),
                json_string(&item.score),
                json_string(&item.match_status),
                json_string(&item.external_match_id),
                json_string(&item.iddaa_code),
                json_string(&item.source_url),
                json_string(&item.archive_status),
                item.matched_odds
                    .map(|value| value.to_string())
                    .unwrap_or_else(|| "null".to_string())
            )
        })
        .collect::<Vec<_>>()
        .join(",");

    let body = format!(
        "{{\"total\":{},\"limit\":{},\"offset\":{},\"elapsed_ms\":{},\"matches\":[{}]}}",
        result.total, result.limit, result.offset, result.elapsed_ms, records
    );

    Ok(HttpResponse::json(200, body, origin))
}

fn match_odds(
    connection: &Connection,
    match_id: i64,
    origin: Option<String>,
) -> Result<HttpResponse, Box<dyn Error>> {
    let exists: bool = connection.query_row(
        "SELECT EXISTS(SELECT 1 FROM matches WHERE id = ?1)",
        [match_id],
        |row| row.get(0),
    )?;

    if !exists {
        return Ok(error_response(404, "Maç bulunamadı.", origin));
    }

    let mut statement = connection.prepare(
        "SELECT ov.ordinal, mc.name, ov.value
         FROM odds_values ov
         JOIN market_columns mc ON mc.ordinal = ov.ordinal
         WHERE ov.match_id = ?1
         ORDER BY ov.ordinal",
    )?;
    let rows = statement.query_map([match_id], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, f64>(2)?,
        ))
    })?;

    let mut odds = Vec::new();
    for row in rows {
        let (ordinal, name, value) = row?;
        odds.push(format!(
            "{{\"ordinal\":{},\"market\":{},\"value\":{}}}",
            ordinal,
            json_string(&name),
            value
        ));
    }

    Ok(HttpResponse::json(
        200,
        format!(
            "{{\"match_id\":{},\"odds\":[{}]}}",
            match_id,
            odds.join(",")
        ),
        origin,
    ))
}

fn source_columns(
    connection: &Connection,
    origin: Option<String>,
) -> Result<HttpResponse, Box<dyn Error>> {
    if !table_exists(connection, "source_columns")? {
        return Ok(error_response(
            409,
            "Bu veritabanında kaynak sütun arşivi yok. CSV dosyasını şema 6 ile yeniden içe aktar.",
            origin,
        ));
    }
    let mut statement = connection
        .prepare("SELECT source_ordinal, name FROM source_columns ORDER BY source_ordinal")?;
    let rows = statement.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut columns = Vec::new();
    for row in rows {
        let (ordinal, name) = row?;
        columns.push(format!(
            "{{\"ordinal\":{},\"name\":{}}}",
            ordinal,
            json_string(&name)
        ));
    }
    Ok(HttpResponse::json(
        200,
        format!("[{}]", columns.join(",")),
        origin,
    ))
}

#[derive(Clone, Copy)]
enum RamOperator {
    Gte,
    Lte,
    Gt,
    Lt,
    Eq,
}
impl RamOperator {
    fn parse(value: &str) -> Option<Self> {
        match value {
            ">=" => Some(Self::Gte),
            "<=" => Some(Self::Lte),
            ">" => Some(Self::Gt),
            "<" => Some(Self::Lt),
            "=" => Some(Self::Eq),
            _ => None,
        }
    }
    fn matches(self, value: i64, target: i64) -> bool {
        match self {
            Self::Gte => value >= target,
            Self::Lte => value <= target,
            Self::Gt => value > target,
            Self::Lt => value < target,
            Self::Eq => value == target,
        }
    }
}
struct RamNumericFilter {
    ordinal: usize,
    operator: RamOperator,
    value: i64,
}
struct RamSummary {
    matches: i64,
    leagues: i64,
    seasons: i64,
    teams: i64,
    scored: i64,
    total_goals: i64,
    ms1: i64,
    msx: i64,
    ms2: i64,
    kg_yes: i64,
    kg_no: i64,
    under15: i64,
    over15: i64,
    under25: i64,
    over25: i64,
    under35: i64,
    over35: i64,
    ht_scored: i64,
    ht_under05: i64,
    ht_over05: i64,
    ht1: i64,
    htx: i64,
    ht2: i64,
    tg01: i64,
    tg23: i64,
    tg45: i64,
    tg6plus: i64,
}
struct ArsivMotoru {
    // All imported source columns are dictionary-encoded in RAM.
    // Each cell stores a u32 dictionary ID; 0 represents NULL/empty.
    source_names: Vec<String>,
    source_values: Vec<Vec<u32>>,
    source_dictionaries: Vec<Vec<String>>,
    source_value_count: usize,
    source_memory_bytes: usize,
    odds: Vec<Vec<(u32, u32)>>,
    leagues: Vec<u16>,
    seasons: Vec<u16>,
    home: Vec<u16>,
    away: Vec<u16>,
    ms: Vec<u8>,
    kg: Vec<u8>,
    ht_ms: Vec<u8>,
    ht_goals: Vec<u32>,
    goals: Vec<u32>,
    league_count: usize,
    season_count: usize,
    team_count: usize,
    row_count: usize,
    odds_count: usize,
    memory_bytes: usize,
}
fn league_summary_key(value: &str) -> String {
    let value = value.trim();
    let bytes = value.as_bytes();
    if bytes.len() >= 9 {
        let suffix = &bytes[bytes.len() - 9..];
        let is_season_suffix = suffix[0..4].iter().all(u8::is_ascii_digit)
            && suffix[4] == b'/'
            && suffix[5..9].iter().all(u8::is_ascii_digit);
        if is_season_suffix {
            return value[..value.len() - 9].trim().to_string();
        }
    }
    value.to_string()
}

fn dictionary_id(value: &str, map: &mut HashMap<String, u16>) -> Result<u16, String> {
    let value = value.trim();
    if value.is_empty() {
        return Ok(0);
    }
    if let Some(id) = map.get(value) {
        return Ok(*id);
    }
    let id =
        u16::try_from(map.len() + 1).map_err(|_| "RAM motoru sözlük sınırı aşıldı.".to_string())?;
    map.insert(value.to_string(), id);
    Ok(id)
}
fn football_season_from_date(value: &str) -> String {
    let value = value.trim();
    if value.is_empty() {
        return String::new();
    }

    // Accept ISO dates (YYYY-MM-DD / YYYY/MM/DD), Turkish dates
    // (DD.MM.YYYY / DD/MM/YYYY / DD-MM-YYYY), and compact DDMMYYYY.
    let parts = value
        .split(|ch: char| !ch.is_ascii_digit())
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>();

    let parsed = if parts.len() >= 3 {
        if parts[0].len() == 4 {
            Some((parts[0], parts[1], parts[2]))
        } else if parts[2].len() == 4 {
            Some((parts[2], parts[1], parts[0]))
        } else {
            None
        }
    } else {
        None
    };

    let (year_text, month_text) = if let Some((year, month, _day)) = parsed {
        (year.to_string(), month.to_string())
    } else {
        let digits = value
            .chars()
            .filter(|c| c.is_ascii_digit())
            .collect::<String>();
        if digits.len() != 8 {
            return String::new();
        }
        (digits[4..8].to_string(), digits[2..4].to_string())
    };

    let (Ok(year), Ok(month)) = (year_text.parse::<i32>(), month_text.parse::<u32>()) else {
        return String::new();
    };
    if !(1900..=2200).contains(&year) || !(1..=12).contains(&month) {
        return String::new();
    }

    let start = if month >= 8 { year } else { year - 1 };
    format!("{start}/{:04}", start + 1)
}

fn score_total_goals(score: &str) -> Option<u32> {
    let (home, away) = score.trim().split_once('-')?;
    if away.contains('-') {
        return None;
    }
    let home = home.trim().parse::<u32>().ok()?;
    let away = away.trim().parse::<u32>().ok()?;
    home.checked_add(away)
}
fn score_codes(score: &str) -> (u8, u8, u8) {
    let Some((h, a)) = score.trim().split_once('-') else {
        return (0, 0, 0);
    };
    if a.contains('-') {
        return (0, 0, 0);
    }
    let (Ok(h), Ok(a)) = (h.trim().parse::<u16>(), a.trim().parse::<u16>()) else {
        return (0, 0, 0);
    };
    (
        if h > a {
            1
        } else if h == a {
            2
        } else {
            3
        },
        if h > 0 && a > 0 { 1 } else { 2 },
        if h + a >= 3 { 2 } else { 1 },
    )
}
impl ArsivMotoru {
    fn load(db: &Connection) -> Result<Self, String> {
        let cols = {
            let mut st = db
                .prepare("SELECT source_ordinal,name FROM source_columns ORDER BY source_ordinal")
                .map_err(|e| e.to_string())?;
            let rows = st
                .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
                .map_err(|e| e.to_string())?;
            rows.map(|row| {
                let (ordinal, name) = row?;
                let ordinal =
                    usize::try_from(ordinal).map_err(|_| rusqlite::Error::InvalidQuery)?;
                Ok((ordinal, name))
            })
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(|e| e.to_string())?
        };
        if cols.is_empty() || cols.len() > 1999 {
            return Err("Kaynak sütun sayısı geçersiz.".into());
        }
        let names = cols
            .iter()
            .map(|(i, n)| (n.as_str(), *i))
            .collect::<HashMap<_, _>>();
        let l = names.get("Lig").or_else(|| names.get("Lig/Sezon")).copied();
        let d = names.get("Tarih").copied();
        let h = names.get("Ev Sahibi").copied();
        let a = names.get("Deplasman").copied();
        let score_column = names.get("Ms Skor").or_else(|| names.get("Skor")).copied();
        let le = l
            .map(|i| format!("COALESCE(s.c{i:03},'')"))
            .unwrap_or("''".into());
        let de = d
            .map(|i| format!("COALESCE(s.c{i:03},'')"))
            .unwrap_or("''".into());
        let he = h
            .map(|i| format!("COALESCE(s.c{i:03},'')"))
            .unwrap_or("''".into());
        let ae = a
            .map(|i| format!("COALESCE(s.c{i:03},'')"))
            .unwrap_or("''".into());
        let se = score_column
            .map(|i| format!("REPLACE(COALESCE(NULLIF(TRIM(s.c{i:03}),''),COALESCE(m.score_norm,'')),' ','')"))
            .unwrap_or("COALESCE(m.score_norm,'')".into());
        let ht_expr = "REPLACE(REPLACE(TRIM(COALESCE(m.ht_score,'')),'–','-'),' ','')";
        let sql=format!("SELECT s.match_id,{le},{de},{he},{ae},{se},{ht_expr} FROM match_source_values s LEFT JOIN matches m ON m.id=s.match_id ORDER BY s.match_id");
        let mut ids = Vec::new();
        let mut row_map = HashMap::new();
        let mut leagues = Vec::new();
        let mut seasons = Vec::new();
        let mut homes = Vec::new();
        let mut aways = Vec::new();
        let mut ms = Vec::new();
        let mut kg = Vec::new();
        let mut ht_ms = Vec::new();
        let mut ht_goals = Vec::new();
        let mut goals = Vec::new();
        let mut league_map = HashMap::new();
        let mut season_map = HashMap::new();
        let mut team_map = HashMap::new();
        {
            let mut st = db.prepare(&sql).map_err(|e| e.to_string())?;
            let rows = st
                .query_map([], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, String>(6)?,
                    ))
                })
                .map_err(|e| e.to_string())?;
            for row in rows {
                let (id, league, date, home, away, score, ht_score) =
                    row.map_err(|e| e.to_string())?;
                let ix = u32::try_from(ids.len())
                    .map_err(|_| "Satır sayısı u32 sınırını aşıyor.".to_string())?;
                row_map.insert(id, ix);
                ids.push(id);
                let season = football_season_from_date(&date);
                leagues.push(dictionary_id(
                    &league_summary_key(&league),
                    &mut league_map,
                )?);
                seasons.push(dictionary_id(&season, &mut season_map)?);
                homes.push(dictionary_id(&home, &mut team_map)?);
                aways.push(dictionary_id(&away, &mut team_map)?);
                let (m, k, _) = score_codes(&score);
                ms.push(m);
                kg.push(k);
                ht_ms.push(score_codes(&ht_score).0);
                ht_goals.push(score_total_goals(&ht_score).unwrap_or(u32::MAX));
                goals.push(if m > 0 {
                    score_total_goals(&score).unwrap_or(u32::MAX)
                } else {
                    u32::MAX
                });
            }
        }
        if ids.is_empty() {
            return Err("Arşiv boş.".into());
        }
        // Load every source column, not only odds and the handful of metadata
        // fields used by the summary. Dictionary encoding keeps repeated values
        // compact while retaining the exact original text for display/filtering.
        let source_names = cols
            .iter()
            .map(|(_, name)| name.clone())
            .collect::<Vec<_>>();
        let mut source_values = (0..cols.len())
            .map(|_| Vec::<u32>::with_capacity(ids.len()))
            .collect::<Vec<_>>();
        let mut source_dictionaries = (0..cols.len())
            .map(|_| vec![String::new()])
            .collect::<Vec<_>>();
        let mut source_maps = (0..cols.len())
            .map(|_| HashMap::<String, u32>::new())
            .collect::<Vec<_>>();
        let projection = cols
            .iter()
            .map(|(ordinal, _)| format!("COALESCE(c{ordinal:03},'')"))
            .collect::<Vec<_>>()
            .join(", ");
        let source_sql =
            format!("SELECT match_id, {projection} FROM match_source_values ORDER BY match_id");
        let mut source_value_count = 0usize;
        {
            let mut statement = db.prepare(&source_sql).map_err(|e| e.to_string())?;
            let mut rows = statement.query([]).map_err(|e| e.to_string())?;
            while let Some(row) = rows.next().map_err(|e| e.to_string())? {
                let match_id = row.get::<_, i64>(0).map_err(|e| e.to_string())?;
                if !row_map.contains_key(&match_id) {
                    continue;
                }
                for column_index in 0..cols.len() {
                    let value = row
                        .get::<_, Option<String>>(column_index + 1)
                        .map_err(|e| e.to_string())?
                        .unwrap_or_default();
                    let id = if value.is_empty() {
                        0
                    } else if let Some(existing) = source_maps[column_index].get(&value) {
                        *existing
                    } else {
                        let next = u32::try_from(source_dictionaries[column_index].len()).map_err(
                            |_| {
                                format!("{} sözlüğü u32 sınırını aştı.", source_names[column_index])
                            },
                        )?;
                        source_dictionaries[column_index].push(value.clone());
                        source_maps[column_index].insert(value, next);
                        next
                    };
                    source_values[column_index].push(id);
                    source_value_count += 1;
                }
            }
        }
        if source_values.iter().any(|column| column.len() != ids.len()) {
            return Err("RAM kaynak sütunlarının satır sayısı arşivle eşleşmiyor.".into());
        }
        drop(source_maps);
        let source_memory_bytes = source_values
            .iter()
            .map(|column| column.capacity() * std::mem::size_of::<u32>())
            .sum::<usize>()
            + source_dictionaries
                .iter()
                .flat_map(|dictionary| dictionary.iter())
                .map(|value| value.capacity())
                .sum::<usize>();
        let mut odds = (0..cols.iter().map(|(i, _)| i + 1).max().unwrap_or(0))
            .map(|_| Vec::new())
            .collect::<Vec<Vec<(u32, u32)>>>();
        {
            let mut st=db.prepare("SELECT mc.source_ordinal,ov.match_id,ov.value FROM odds_values ov JOIN market_columns mc ON mc.ordinal=ov.ordinal WHERE mc.source_ordinal IS NOT NULL ORDER BY mc.source_ordinal,ov.match_id").map_err(|e|e.to_string())?;
            let rows = st
                .query_map([], |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, f64>(2)?,
                    ))
                })
                .map_err(|e| e.to_string())?;
            for row in rows {
                let (ordinal, id, value) = row.map_err(|e| e.to_string())?;
                let Ok(ordinal) = usize::try_from(ordinal) else {
                    continue;
                };
                if ordinal >= odds.len() || !value.is_finite() || value < 0.0 {
                    continue;
                }
                if let Some(ix) = row_map.get(&id) {
                    let scaled = (value * 1_000_000.0).round();
                    if scaled <= u32::MAX as f64 {
                        odds[ordinal].push((*ix, scaled as u32));
                    }
                }
            }
        }
        let odds_count = odds.iter().map(Vec::len).sum::<usize>();
        let memory_bytes = source_memory_bytes
            + odds_count * 8
            + ids.len() * 8
            + seasons.len() * 2
            + homes.len() * 2
            + aways.len() * 2
            + leagues.len() * 2
            + goals.len() * 4
            + ht_goals.len() * 4
            + ms.len()
            + kg.len();
        Ok(Self {
            row_count: ids.len(),
            source_names,
            source_values,
            source_dictionaries,
            source_value_count,
            source_memory_bytes,
            odds,
            leagues,
            league_count: league_map.len(),
            season_count: season_map.len(),
            team_count: team_map.len(),
            seasons,
            home: homes,
            away: aways,
            ms,
            kg,
            ht_ms,
            ht_goals,
            goals,
            odds_count,
            memory_bytes,
        })
    }
    fn summarize(&self, filters: &[RamNumericFilter]) -> RamSummary {
        let mut mask = vec![true; self.row_count];
        for f in filters {
            let mut next = vec![false; self.row_count];
            if let Some(col) = self.odds.get(f.ordinal) {
                for &(ix, v) in col {
                    if mask[ix as usize] && f.operator.matches(v as i64, f.value) {
                        next[ix as usize] = true;
                    }
                }
            }
            mask = next;
        }
        let mut seen_league = vec![false; self.league_count + 1];
        let mut seen_season = vec![false; self.season_count + 1];
        let mut seen_team = vec![false; self.team_count + 1];
        let mut x = RamSummary {
            matches: 0,
            leagues: 0,
            seasons: 0,
            teams: 0,
            scored: 0,
            total_goals: 0,
            ms1: 0,
            msx: 0,
            ms2: 0,
            kg_yes: 0,
            kg_no: 0,
            under15: 0,
            over15: 0,
            under25: 0,
            over25: 0,
            under35: 0,
            over35: 0,
            ht_scored: 0,
            ht_under05: 0,
            ht_over05: 0,
            ht1: 0,
            htx: 0,
            ht2: 0,
            tg01: 0,
            tg23: 0,
            tg45: 0,
            tg6plus: 0,
        };
        for i in 0..self.row_count {
            if !mask[i] {
                continue;
            }
            x.matches += 1;
            let li = self.leagues[i] as usize;
            if li > 0 && !seen_league[li] {
                seen_league[li] = true;
                x.leagues += 1;
            }
            let si = self.seasons[i] as usize;
            if si > 0 && !seen_season[si] {
                seen_season[si] = true;
                x.seasons += 1;
            }
            for ti in [self.home[i], self.away[i]] {
                let ti = ti as usize;
                if ti > 0 && !seen_team[ti] {
                    seen_team[ti] = true;
                    x.teams += 1;
                }
            }
            match self.ms[i] {
                1 => {
                    x.ms1 += 1;
                    x.scored += 1
                }
                2 => {
                    x.msx += 1;
                    x.scored += 1
                }
                3 => {
                    x.ms2 += 1;
                    x.scored += 1
                }
                _ => {}
            }
            if self.goals[i] != u32::MAX {
                x.total_goals += self.goals[i] as i64;
            }
            match self.kg[i] {
                1 => x.kg_yes += 1,
                2 => x.kg_no += 1,
                _ => {}
            }
            if self.goals[i] != u32::MAX {
                let g = self.goals[i];
                if g <= 1 {
                    x.under15 += 1;
                    x.tg01 += 1;
                } else {
                    x.over15 += 1;
                }
                if g <= 2 {
                    x.under25 += 1;
                } else {
                    x.over25 += 1;
                }
                if g <= 3 {
                    x.under35 += 1;
                } else {
                    x.over35 += 1;
                }
                match g {
                    0..=1 => {}
                    2..=3 => x.tg23 += 1,
                    4..=5 => x.tg45 += 1,
                    _ => x.tg6plus += 1,
                }
            }
            match self.ht_ms[i] {
                1 => {
                    x.ht1 += 1;
                    x.ht_scored += 1;
                }
                2 => {
                    x.htx += 1;
                    x.ht_scored += 1;
                }
                3 => {
                    x.ht2 += 1;
                    x.ht_scored += 1;
                }
                _ => {}
            }
            if self.ht_goals[i] != u32::MAX {
                if self.ht_goals[i] == 0 {
                    x.ht_under05 += 1;
                } else {
                    x.ht_over05 += 1;
                }
            }
        }
        x
    }
    fn benchmark(&self, ordinal: i64, min: f64, max: f64) -> Option<i64> {
        let ordinal = usize::try_from(ordinal).ok()?;
        let col = self.odds.get(ordinal)?;
        if col.is_empty() {
            return None;
        }
        let lo = (min * 1_000_000.0).round() as i64;
        let hi = (max * 1_000_000.0).round() as i64;
        Some(
            col.iter()
                .filter(|(_, v)| (*v as i64) >= lo && (*v as i64) <= hi)
                .count() as i64,
        )
    }
    fn benchmark_sample(&self, ordinal: usize) -> Option<&str> {
        self.source_dictionaries
            .get(ordinal)?
            .iter()
            .find(|value| !value.trim().is_empty())
            .map(String::as_str)
    }
    // Numeric source fields (scores/goals/etc.) are dictionary-encoded too.
    // Count them directly from RAM instead of falling back to a SQLite table scan.
    fn benchmark_source_numeric(&self, ordinal: i64, min: f64, max: f64) -> Option<i64> {
        let ordinal = usize::try_from(ordinal).ok()?;
        let values = self.source_values.get(ordinal)?;
        let dictionary = self.source_dictionaries.get(ordinal)?;
        if values.len() != self.row_count || !min.is_finite() || !max.is_finite() {
            return None;
        }
        let matching_ids = dictionary
            .iter()
            .map(|value| {
                value
                    .trim()
                    .replace(',', ".")
                    .parse::<f64>()
                    .map(|number| number.is_finite() && number >= min && number <= max)
                    .unwrap_or(false)
            })
            .collect::<Vec<_>>();
        Some(
            values
                .iter()
                .filter(|&&id| matching_ids.get(id as usize).copied().unwrap_or(false))
                .count() as i64,
        )
    }
    fn benchmark_text(&self, ordinal: i64, needle: &str) -> Option<i64> {
        let ordinal = usize::try_from(ordinal).ok()?;
        let values = self.source_values.get(ordinal)?;
        let dictionary = self.source_dictionaries.get(ordinal)?;
        let needle = exor_engine::tr_lower(needle);
        if needle.is_empty() || values.len() != self.row_count {
            return None;
        }
        let matching_ids = dictionary
            .iter()
            .map(|value| exor_engine::tr_lower(value).contains(&needle))
            .collect::<Vec<_>>();
        Some(
            values
                .iter()
                .filter(|&&id| matching_ids.get(id as usize).copied().unwrap_or(false))
                .count() as i64,
        )
    }
}

fn source_query(
    connection: &Connection,
    parameters: &HashMap<String, String>,
    origin: Option<String>,
    memory_engine: Option<&ArsivMotoru>,
) -> Result<HttpResponse, String> {
    let started = std::time::Instant::now();
    let has_source_values =
        table_exists(connection, "match_source_values").map_err(|error| error.to_string())?;
    let has_source_columns =
        table_exists(connection, "source_columns").map_err(|error| error.to_string())?;
    if !has_source_values || !has_source_columns {
        return Ok(error_response(
            409,
            "Kaynak sütun tabloları bulunamadı. CSV dosyasını şema 6 ile yeniden içe aktar.",
            origin,
        ));
    }

    let column_count_raw: i64 = connection
        .query_row("SELECT COUNT(*) FROM source_columns", [], |row| row.get(0))
        .map_err(|error| error.to_string())?;
    let column_count = usize::try_from(column_count_raw)
        .map_err(|_| "Kaynak sütun sayısı negatif veya geçersiz.".to_string())?;
    if column_count == 0 || column_count > 1999 {
        return Err("Kaynak sütun sayısı desteklenen aralıkta değil.".to_string());
    }

    // Use the existing trigram FTS index for indexed metadata source columns.
    let source_column_names = {
        let mut statement = connection
            .prepare("SELECT source_ordinal, name FROM source_columns")
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|error| error.to_string())?;
        let mut names = HashMap::new();
        for row in rows {
            let (ordinal, name) = row.map_err(|error| error.to_string())?;
            if let Ok(ordinal) = usize::try_from(ordinal) {
                names.insert(ordinal, name);
            }
        }
        names
    };
    let has_matches_fts =
        table_exists(connection, "matches_fts").map_err(|error| error.to_string())?;
    let has_metadata_fts =
        table_exists(connection, "matches_metadata_fts").map_err(|error| error.to_string())?;
    let has_odds_values =
        table_exists(connection, "odds_values").map_err(|error| error.to_string())?;

    let selected = if let Some(raw) = parameters.get("columns") {
        let mut values = Vec::new();
        for part in raw.split(',').filter(|part| !part.is_empty()) {
            let ordinal = part
                .parse::<usize>()
                .map_err(|_| "columns parametresi geçersiz.".to_string())?;
            if ordinal >= column_count || values.contains(&ordinal) {
                return Err(format!("Geçersiz veya yinelenen sütun numarası: {ordinal}"));
            }
            values.push(ordinal);
        }
        if values.is_empty() {
            return Err("En az bir kaynak sütunu seçilmelidir.".to_string());
        }
        values
    } else {
        (0..column_count).collect::<Vec<_>>()
    };

    let sort_ordinal = parameters
        .get("sort_ordinal")
        .map(|value| {
            value
                .parse::<usize>()
                .map_err(|_| "sort_ordinal geçerli bir tam sayı değil.".to_string())
        })
        .transpose()?
        .unwrap_or(0);
    if sort_ordinal >= column_count {
        return Err("Sıralama sütunu kaynak aralığının dışında.".to_string());
    }
    let direction = match parameters
        .get("direction")
        .map(String::as_str)
        .unwrap_or("asc")
    {
        "asc" => "ASC",
        "desc" => "DESC",
        value => return Err(format!("Desteklenmeyen sıralama yönü: {value}")),
    };
    let limit = parameters
        .get("limit")
        .map(|value| {
            value
                .parse::<usize>()
                .map_err(|_| "limit geçersiz.".to_string())
        })
        .transpose()?
        .unwrap_or(100)
        .clamp(1, 500);
    let offset = parameters
        .get("offset")
        .map(|value| {
            value
                .parse::<usize>()
                .map_err(|_| "offset geçersiz.".to_string())
        })
        .transpose()?
        .unwrap_or(0);
    if offset > 10_000_000 {
        return Err("offset üst sınırı 10.000.000.".to_string());
    }

    let mut conditions = Vec::new();
    let mut values = Vec::<Value>::new();
    let mut ram_filters = Vec::<RamNumericFilter>::new();
    let mut ram_eligible = true;
    for (key, raw_value) in parameters {
        let (ordinal_text, forced_operator) = if let Some(value) = key.strip_prefix("filter_min.") {
            (value, Some(">="))
        } else if let Some(value) = key.strip_prefix("filter_max.") {
            (value, Some("<="))
        } else if let Some(value) = key.strip_prefix("filter.") {
            (value, None)
        } else {
            continue;
        };
        let ordinal = ordinal_text
            .parse::<usize>()
            .map_err(|_| format!("Filtre sütun numarası geçersiz: {ordinal_text}"))?;
        if ordinal >= column_count {
            return Err(format!(
                "Filtre sütunu kaynak aralığının dışında: {ordinal}"
            ));
        }
        let value = raw_value.trim();
        if value.is_empty() {
            continue;
        }
        let column = format!("c{ordinal:03}");
        let mut numeric = None;
        if let Some(operator) = forced_operator {
            if let Ok(parsed) = value.replace(',', ".").parse::<f64>() {
                if parsed.is_finite() {
                    numeric = Some((operator, parsed));
                }
            }
            if numeric.is_none() {
                ram_eligible = false;
                conditions.push(format!("COALESCE(\"{column}\",'') {operator} ?"));
                values.push(Value::Text(value.to_string()));
                continue;
            }
            if has_odds_values {
                let market_ordinal: Option<i64> = connection
                    .query_row(
                        "SELECT ordinal FROM market_columns WHERE source_ordinal = ?1 LIMIT 1",
                        [ordinal as i64],
                        |row| row.get(0),
                    )
                    .ok();
                if let Some(market_ordinal) =
                    market_ordinal.filter(|value| (0..256).contains(value))
                {
                    conditions.push(format!(
                        "match_id IN (SELECT match_id FROM odds_values WHERE ordinal = ? AND value {operator} ?)"
                    ));
                    values.push(Value::Integer(market_ordinal));
                    let parsed = numeric.unwrap().1;
                    values.push(Value::Real(parsed));
                    if let Some(op) = RamOperator::parse(operator) {
                        ram_filters.push(RamNumericFilter {
                            ordinal,
                            operator: op,
                            value: (parsed * 1_000_000.0).round() as i64,
                        });
                    } else {
                        ram_eligible = false;
                    }
                    continue;
                }
            }
            ram_eligible = false;
            let parsed = numeric.unwrap().1;
            conditions.push(format!(
                "TRIM(COALESCE(\"{column}\",'')) <> '' AND CAST(REPLACE(TRIM(\"{column}\"),',','.') AS REAL) {operator} ?"
            ));
            values.push(Value::Real(parsed));
        } else {
            for operator in [">=", "<=", ">", "<", "="] {
                if let Some(number) = value.strip_prefix(operator) {
                    if let Ok(parsed) = number.trim().replace(',', ".").parse::<f64>() {
                        if parsed.is_finite() {
                            numeric = Some((operator, parsed));
                        }
                    }
                    break;
                }
            }
        }
        if let Some((operator, number)) = numeric {
            let market_ordinal: Option<i64> = if has_odds_values {
                connection
                    .query_row(
                        "SELECT ordinal FROM market_columns WHERE source_ordinal = ?1 LIMIT 1",
                        [ordinal as i64],
                        |row| row.get(0),
                    )
                    .ok()
            } else {
                None
            };
            if let Some(market_ordinal) = market_ordinal.filter(|value| (0..256).contains(value)) {
                conditions.push(format!(
                    "match_id IN (SELECT match_id FROM odds_values WHERE ordinal = ? AND value {operator} ?)"
                ));
                values.push(Value::Integer(market_ordinal));
                values.push(Value::Real(number));
                if let Some(op) = RamOperator::parse(operator) {
                    ram_filters.push(RamNumericFilter {
                        ordinal,
                        operator: op,
                        value: (number * 1_000_000.0).round() as i64,
                    });
                } else {
                    ram_eligible = false;
                }
            } else {
                ram_eligible = false;
                conditions.push(format!(
                    "TRIM(COALESCE(\"{column}\",'')) <> '' AND CAST(REPLACE(TRIM(\"{column}\"),',','.') AS REAL) {operator} ?"
                ));
                values.push(Value::Real(number));
            }
        } else {
            ram_eligible = false;
            let normalized = exor_engine::tr_lower(value);
            let indexed_field = source_column_names.get(&ordinal).map(String::as_str);
            let metadata_fts_column = match indexed_field {
                Some("Tarih") => Some("match_date"),
                Some("Saat") => Some("match_time"),
                Some("Lig") | Some("Lig/Sezon") => Some("league"),
                Some("Ev Sahibi") => Some("home_team"),
                Some("Deplasman") => Some("away_team"),
                Some("Maç") => Some("match_name"),
                Some("1y Skor") | Some("İY Skor") => Some("ht_score"),
                Some("Ms Skor") | Some("Skor") => Some("score"),
                Some("Maç Durumu") => Some("match_status"),
                Some("Maç ID") => Some("external_match_id"),
                Some("İddaa Kodu") => Some("iddaa_code"),
                Some("Kaynak URL") => Some("source_url"),
                Some("Arşiv Sayfa Durumu") => Some("archive_status"),
                Some("Kaynak") => Some("source_label"),
                _ => None,
            };
            let legacy_fts_column = match indexed_field {
                Some("Lig/Sezon") => Some("league"),
                Some("Ev Sahibi") => Some("home_team"),
                Some("Deplasman") => Some("away_team"),
                _ => None,
            };
            if let Some(fts_column) =
                metadata_fts_column.filter(|_| normalized.chars().count() >= 3 && has_metadata_fts)
            {
                conditions.push(format!(
                    "match_id IN (SELECT rowid FROM matches_metadata_fts WHERE {fts_column} MATCH ?)"
                ));
                values.push(Value::Text(format!(
                    "\"{}\"",
                    normalized.replace('"', "\"\"")
                )));
            } else if let Some(fts_column) =
                legacy_fts_column.filter(|_| normalized.chars().count() >= 3 && has_matches_fts)
            {
                conditions.push(format!(
                    "match_id IN (SELECT rowid FROM matches_fts WHERE {fts_column} MATCH ?)"
                ));
                values.push(Value::Text(format!(
                    "\"{}\"",
                    normalized.replace('"', "\"\"")
                )));
            } else {
                conditions.push(format!(
                    "instr(exor_tr_lower(COALESCE(\"{column}\",'')), ?) > 0"
                ));
                values.push(Value::Text(normalized));
            }
        }
    }

    if let Some(team) = parameters
        .get("team")
        .map(String::as_str)
        .filter(|value| !value.trim().is_empty())
    {
        ram_eligible = false;
        let home: Option<i64> = connection
            .query_row(
                "SELECT source_ordinal FROM source_columns WHERE name = 'Ev Sahibi' LIMIT 1",
                [],
                |row| row.get(0),
            )
            .ok();
        let away: Option<i64> = connection
            .query_row(
                "SELECT source_ordinal FROM source_columns WHERE name = 'Deplasman' LIMIT 1",
                [],
                |row| row.get(0),
            )
            .ok();
        if let (Some(home), Some(away)) = (home, away) {
            let normalized = exor_engine::tr_lower(team.trim());
            if has_matches_fts && normalized.chars().count() >= 3 {
                let phrase = format!("\"{}\"", normalized.replace('"', "\"\""));
                conditions.push(
                    "(match_id IN (SELECT rowid FROM matches_fts WHERE home_team MATCH ?) OR
                      match_id IN (SELECT rowid FROM matches_fts WHERE away_team MATCH ?))"
                        .to_string(),
                );
                values.push(Value::Text(phrase.clone()));
                values.push(Value::Text(phrase));
            } else {
                conditions.push(format!(
                    "(instr(exor_tr_lower(COALESCE(\"c{home:03}\",'')), ?) > 0 OR instr(exor_tr_lower(COALESCE(\"c{away:03}\",'')), ?) > 0)"
                ));
                values.push(Value::Text(normalized.clone()));
                values.push(Value::Text(normalized));
            }
        }
    }
    let where_sql = if conditions.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", conditions.join(" AND "))
    };
    exor_engine::query::register_query_functions(connection).map_err(|error| error.to_string())?;

    let ram_summary = if ram_eligible {
        memory_engine.map(|engine| engine.summarize(&ram_filters))
    } else {
        None
    };
    let total: i64 = if let Some(summary) = &ram_summary {
        summary.matches
    } else {
        let total_sql = format!("SELECT COUNT(*) FROM match_source_values{where_sql}");
        connection
            .query_row(&total_sql, params_from_iter(values.iter()), |row| {
                row.get(0)
            })
            .map_err(|error| error.to_string())?
    };

    let selected_sql = selected
        .iter()
        .map(|ordinal| format!("\"c{ordinal:03}\""))
        .collect::<Vec<_>>()
        .join(", ");
    let data_sql = format!(
        "SELECT match_id, {selected_sql} FROM match_source_values{where_sql} ORDER BY \"c{sort_ordinal:03}\" COLLATE EXOR_TR_V2 {direction}, match_id ASC LIMIT ? OFFSET ?"
    );
    let mut data_values = values.clone();
    data_values.push(Value::Integer(limit as i64));
    data_values.push(Value::Integer(offset as i64));
    let mut statement = connection
        .prepare(&data_sql)
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map(params_from_iter(data_values.iter()), |row| {
            let id = row.get::<_, i64>(0)?;
            let mut cells = Vec::with_capacity(selected.len());
            for index in 0..selected.len() {
                cells.push(row.get::<_, String>(index + 1)?);
            }
            Ok((id, cells))
        })
        .map_err(|error| error.to_string())?;

    let mut records = Vec::new();
    for row in rows {
        let (id, cells) = row.map_err(|error| error.to_string())?;
        let cells_json = cells
            .iter()
            .map(|value| json_string(value))
            .collect::<Vec<_>>()
            .join(",");
        records.push(format!("{{\"id\":{id},\"values\":[{cells_json}]}}"));
    }

    let mut column_statement = connection.prepare(
        &format!(
            "SELECT source_ordinal, name FROM source_columns WHERE source_ordinal IN ({}) ORDER BY source_ordinal",
            selected.iter().map(|_| "?").collect::<Vec<_>>().join(",")
        )
    ).map_err(|error| error.to_string())?;
    let selected_i64 = selected
        .iter()
        .map(|value| *value as i64)
        .collect::<Vec<_>>();
    let column_rows = column_statement
        .query_map(params_from_iter(selected_i64.iter()), |row| {
            Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
        })
        .map_err(|error| error.to_string())?;
    let mut column_json = Vec::new();
    for row in column_rows {
        let (ordinal, name) = row.map_err(|error| error.to_string())?;
        column_json.push(format!(
            "{{\"ordinal\":{ordinal},\"name\":{}}}",
            json_string(&name)
        ));
    }

    let find_source_ordinal = |name: &str| -> Result<Option<usize>, String> {
        let ordinal = connection.query_row(
            "SELECT source_ordinal FROM source_columns WHERE name = ?1 LIMIT 1",
            [name],
            |row| row.get::<_, i64>(0),
        );
        Ok(ordinal.ok().and_then(|value| usize::try_from(value).ok()))
    };
    let league_ordinal = find_source_ordinal("Lig")?.or(find_source_ordinal("Lig/Sezon")?);
    let home_ordinal = find_source_ordinal("Ev Sahibi")?;
    let away_ordinal = find_source_ordinal("Deplasman")?;
    let date_ordinal = find_source_ordinal("Tarih")?;
    let score_ordinal = find_source_ordinal("Ms Skor")?.or(find_source_ordinal("Skor")?);
    type ArchiveSummaryValues = (
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
    );
    let (
        summary_matches,
        summary_leagues,
        summary_seasons,
        summary_teams,
        scored_matches,
        total_goals,
        ms1,
        msx,
        ms2,
        kg_yes,
        kg_no,
        under15,
        over15,
        under25,
        over25,
        under35,
        over35,
        ht_scored,
        ht_under05,
        ht_over05,
        ht1,
        htx,
        ht2,
        tg01,
        tg23,
        tg45,
        tg6plus,
    ): ArchiveSummaryValues = if let Some(summary) = &ram_summary {
        (
            summary.matches,
            summary.leagues,
            summary.seasons,
            summary.teams,
            summary.scored,
            summary.total_goals,
            summary.ms1,
            summary.msx,
            summary.ms2,
            summary.kg_yes,
            summary.kg_no,
            summary.under15,
            summary.over15,
            summary.under25,
            summary.over25,
            summary.under35,
            summary.over35,
            summary.ht_scored,
            summary.ht_under05,
            summary.ht_over05,
            summary.ht1,
            summary.htx,
            summary.ht2,
            summary.tg01,
            summary.tg23,
            summary.tg45,
            summary.tg6plus,
        )
    } else if let (Some(league), Some(home), Some(away), Some(date), Some(score_col)) = (
        league_ordinal,
        home_ordinal,
        away_ordinal,
        date_ordinal,
        score_ordinal,
    ) {
        let summary_sql = format!(
            "WITH filtered AS MATERIALIZED (
                SELECT s.match_id, s.c{league:03} AS league,
                       s.c{home:03} AS home, s.c{away:03} AS away,
                       s.c{date:03} AS match_date,
                       REPLACE(COALESCE(NULLIF(TRIM(s.c{score_col:03}),''),m.score_norm),' ','') AS score,
                       REPLACE(REPLACE(TRIM(COALESCE(m.ht_score,'')),'–','-'),' ','') AS ht_score
                FROM match_source_values s
                JOIN matches m ON m.id = s.match_id{where_sql}
             ), teams AS (
                SELECT TRIM(home) AS team FROM filtered WHERE TRIM(COALESCE(home,'')) <> ''
                UNION
                SELECT TRIM(away) AS team FROM filtered WHERE TRIM(COALESCE(away,'')) <> ''
             ), scored AS (
                SELECT
                  CAST(substr(score, 1, instr(score, '-') - 1) AS INTEGER) AS hg,
                  CAST(substr(score, instr(score, '-') + 1) AS INTEGER) AS ag,
                  CASE WHEN instr(ht_score,'-')>1 AND length(ht_score)-length(replace(ht_score,'-',''))=1 AND ht_score NOT GLOB '*[^0-9-]*'
                    THEN CAST(substr(ht_score,1,instr(ht_score,'-')-1) AS INTEGER) END AS hth,
                  CASE WHEN instr(ht_score,'-')>1 AND length(ht_score)-length(replace(ht_score,'-',''))=1 AND ht_score NOT GLOB '*[^0-9-]*'
                    THEN CAST(substr(ht_score,instr(ht_score,'-')+1) AS INTEGER) END AS hta
                FROM filtered
                WHERE instr(score, '-') > 1
                  AND length(score) - length(replace(score, '-', '')) = 1
                  AND score NOT GLOB '*[^0-9-]*'
                  AND substr(score, instr(score, '-') + 1) <> ''
             )
             SELECT
                (SELECT COUNT(*) FROM filtered),
                (SELECT COUNT(DISTINCT CASE
                    WHEN substr(TRIM(league), -9) GLOB '[0-9][0-9][0-9][0-9]/[0-9][0-9][0-9][0-9]'
                    THEN TRIM(substr(TRIM(league), 1, length(TRIM(league)) - 9))
                    ELSE TRIM(league) END)
                 FROM filtered WHERE TRIM(COALESCE(league,'')) <> ''),
                (SELECT COUNT(DISTINCT CASE
                    WHEN TRIM(match_date) GLOB '??/??/????' THEN
                      CASE WHEN CAST(substr(TRIM(match_date),4,2) AS INTEGER) >= 8
                        THEN substr(TRIM(match_date),7,4) || '/' || printf('%04d',CAST(substr(TRIM(match_date),7,4) AS INTEGER)+1)
                        ELSE printf('%04d',CAST(substr(TRIM(match_date),7,4) AS INTEGER)-1) || '/' || substr(TRIM(match_date),7,4) END
                    WHEN TRIM(match_date) GLOB '????-??-??' THEN
                      CASE WHEN CAST(substr(TRIM(match_date),6,2) AS INTEGER) >= 8
                        THEN substr(TRIM(match_date),1,4) || '/' || printf('%04d',CAST(substr(TRIM(match_date),1,4) AS INTEGER)+1)
                        ELSE printf('%04d',CAST(substr(TRIM(match_date),1,4) AS INTEGER)-1) || '/' || substr(TRIM(match_date),1,4) END
                    ELSE NULL END)
                 FROM filtered),
                (SELECT COUNT(*) FROM teams),
                (SELECT COUNT(*) FROM scored),
                (SELECT COALESCE(SUM(hg + ag), 0) FROM scored),
                (SELECT COUNT(*) FROM scored WHERE hg > ag),
                (SELECT COUNT(*) FROM scored WHERE hg = ag),
                (SELECT COUNT(*) FROM scored WHERE hg < ag),
                (SELECT COUNT(*) FROM scored WHERE hg > 0 AND ag > 0),
                (SELECT COUNT(*) FROM scored WHERE hg = 0 OR ag = 0),
                (SELECT COUNT(*) FROM scored WHERE hg + ag <= 1),
                (SELECT COUNT(*) FROM scored WHERE hg + ag >= 2),
                (SELECT COUNT(*) FROM scored WHERE hg + ag <= 2),
                (SELECT COUNT(*) FROM scored WHERE hg + ag >= 3),
                (SELECT COUNT(*) FROM scored WHERE hg + ag <= 3),
                (SELECT COUNT(*) FROM scored WHERE hg + ag >= 4),
                (SELECT COUNT(*) FROM scored WHERE hth IS NOT NULL AND hta IS NOT NULL),
                (SELECT COUNT(*) FROM scored WHERE hth IS NOT NULL AND hta IS NOT NULL AND hth + hta = 0),
                (SELECT COUNT(*) FROM scored WHERE hth IS NOT NULL AND hta IS NOT NULL AND hth + hta >= 1),
                (SELECT COUNT(*) FROM scored WHERE hth > hta),
                (SELECT COUNT(*) FROM scored WHERE hth = hta),
                (SELECT COUNT(*) FROM scored WHERE hth < hta),
                (SELECT COUNT(*) FROM scored WHERE hg + ag BETWEEN 0 AND 1),
                (SELECT COUNT(*) FROM scored WHERE hg + ag BETWEEN 2 AND 3),
                (SELECT COUNT(*) FROM scored WHERE hg + ag BETWEEN 4 AND 5),
                (SELECT COUNT(*) FROM scored WHERE hg + ag >= 6)"
        );
        connection
            .query_row(&summary_sql, params_from_iter(values.iter()), |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                    row.get(7)?,
                    row.get(8)?,
                    row.get(9)?,
                    row.get(10)?,
                    row.get(11)?,
                    row.get(12)?,
                    row.get(13)?,
                    row.get(14)?,
                    row.get(15)?,
                    row.get(16)?,
                    row.get(17)?,
                    row.get(18)?,
                    row.get(19)?,
                    row.get(20)?,
                    row.get(21)?,
                    row.get(22)?,
                    row.get(23)?,
                    row.get(24)?,
                    row.get(25)?,
                    row.get(26)?,
                ))
            })
            .map_err(|error| error.to_string())?
    } else {
        (
            total, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        )
    };
    let elapsed_ms = started.elapsed().as_millis();
    Ok(HttpResponse::json(200, format!(
        "{{\"total\":{total},\"summary\":{{\"matches\":{summary_matches},\"leagues\":{summary_leagues},\"seasons\":{summary_seasons},\"teams\":{summary_teams},\"scored_matches\":{scored_matches},\"total_goals\":{total_goals},\"ms1\":{ms1},\"msx\":{msx},\"ms2\":{ms2},\"kg_yes\":{kg_yes},\"kg_no\":{kg_no},\"under15\":{under15},\"over15\":{over15},\"under25\":{under25},\"over25\":{over25},\"under35\":{under35},\"over35\":{over35},\"ht_scored\":{ht_scored},\"ht_under05\":{ht_under05},\"ht_over05\":{ht_over05},\"ht1\":{ht1},\"htx\":{htx},\"ht2\":{ht2},\"tg01\":{tg01},\"tg23\":{tg23},\"tg45\":{tg45},\"tg6plus\":{tg6plus}}},\"limit\":{limit},\"offset\":{offset},\"elapsed_ms\":{elapsed_ms},\"columns\":[{}],\"rows\":[{}]}}",
        column_json.join(","), records.join(",")
    ), origin))
}

fn team_performance(
    connection: &Connection,
    parameters: &HashMap<String, String>,
    origin: Option<String>,
) -> Result<HttpResponse, String> {
    let team = parameters.get("team").map(|v| v.trim()).unwrap_or("");
    if team.chars().count() < 2 {
        return Ok(HttpResponse::json(
            200,
            "{\"groups\":[]}".to_string(),
            origin,
        ));
    }
    let league_filter = parameters.get("league").map(|v| v.trim()).unwrap_or("");
    exor_engine::query::register_query_functions(connection).map_err(|e| e.to_string())?;
    let scanned_matches: i64 = connection
        .query_row("SELECT COUNT(*) FROM matches", [], |row| row.get(0))
        .map_err(|e| e.to_string())?;
    let sql = r#"
      WITH parsed AS (
        SELECT league, match_date, home_team, away_team,
          CASE WHEN match_date GLOB '????-??-??' THEN
            CASE WHEN CAST(substr(match_date,6,2) AS INTEGER)>=8
              THEN substr(match_date,1,4)||'/'||printf('%04d',CAST(substr(match_date,1,4) AS INTEGER)+1)
              ELSE printf('%04d',CAST(substr(match_date,1,4) AS INTEGER)-1)||'/'||substr(match_date,1,4) END
            WHEN match_date GLOB '??/??/????' THEN
            CASE WHEN CAST(substr(match_date,4,2) AS INTEGER)>=8
              THEN substr(match_date,7,4)||'/'||printf('%04d',CAST(substr(match_date,7,4) AS INTEGER)+1)
              ELSE printf('%04d',CAST(substr(match_date,7,4) AS INTEGER)-1)||'/'||substr(match_date,7,4) END
            ELSE 'Sezon bilinmiyor' END AS season,
          REPLACE(REPLACE(TRIM(COALESCE(score,'')),'–','-'),' ','') AS ft,
          REPLACE(REPLACE(TRIM(COALESCE(ht_score,'')),'–','-'),' ','') AS ht
        FROM matches
        WHERE TRIM(COALESCE(home_team,''))<>'' AND TRIM(COALESCE(away_team,''))<>''
          AND instr(exor_tr_lower(COALESCE(home_team,'')||' '||COALESCE(away_team,'')), exor_tr_lower(?1))>0
          AND (?2='' OR instr(exor_tr_lower(COALESCE(league,'')),exor_tr_lower(?2))>0)
      ), valid AS (
        SELECT *,
          CAST(substr(ft,1,instr(ft,'-')-1) AS INTEGER) AS fth,
          CAST(substr(ft,instr(ft,'-')+1) AS INTEGER) AS fta,
          CASE WHEN instr(ht,'-')>1 AND length(ht)-length(replace(ht,'-',''))=1 AND ht NOT GLOB '*[^0-9-]*'
            THEN CAST(substr(ht,1,instr(ht,'-')-1) AS INTEGER) END AS hth,
          CASE WHEN instr(ht,'-')>1 AND length(ht)-length(replace(ht,'-',''))=1 AND ht NOT GLOB '*[^0-9-]*'
            THEN CAST(substr(ht,instr(ht,'-')+1) AS INTEGER) END AS hta
        FROM parsed
        WHERE instr(ft,'-')>1 AND length(ft)-length(replace(ft,'-',''))=1
          AND ft NOT GLOB '*[^0-9-]*' AND substr(ft,instr(ft,'-')+1)<>''
      ), perspectives AS (
        SELECT league,season,home_team AS team,1 AS is_home,fth AS gf,fta AS ga,
          hth AS hgf,hta AS hga FROM valid
        UNION ALL
        SELECT league,season,away_team AS team,0 AS is_home,fta AS gf,fth AS ga,
          hta AS hgf,hth AS hga FROM valid
      )
      SELECT league,season,team,COUNT(*) AS played,
        SUM(is_home) AS home_played,COUNT(*)-SUM(is_home) AS away_played,
        SUM(CASE WHEN gf>ga THEN 1 ELSE 0 END) AS wins,
        SUM(CASE WHEN gf=ga THEN 1 ELSE 0 END) AS draws,
        SUM(CASE WHEN gf<ga THEN 1 ELSE 0 END) AS losses,
        SUM(CASE WHEN is_home=1 AND gf>ga THEN 1 ELSE 0 END) AS home_wins,
        SUM(CASE WHEN is_home=1 AND gf=ga THEN 1 ELSE 0 END) AS home_draws,
        SUM(CASE WHEN is_home=1 AND gf<ga THEN 1 ELSE 0 END) AS home_losses,
        SUM(CASE WHEN is_home=0 AND gf>ga THEN 1 ELSE 0 END) AS away_wins,
        SUM(CASE WHEN is_home=0 AND gf=ga THEN 1 ELSE 0 END) AS away_draws,
        SUM(CASE WHEN is_home=0 AND gf<ga THEN 1 ELSE 0 END) AS away_losses,
        SUM(CASE WHEN gf>0 AND ga>0 THEN 1 ELSE 0 END) AS btts_yes,
        SUM(CASE WHEN gf=0 OR ga=0 THEN 1 ELSE 0 END) AS btts_no,
        SUM(CASE WHEN gf+ga<2 THEN 1 ELSE 0 END) AS under15,
        SUM(CASE WHEN gf+ga>=2 THEN 1 ELSE 0 END) AS over15,
        SUM(CASE WHEN gf+ga<3 THEN 1 ELSE 0 END) AS under25,
        SUM(CASE WHEN gf+ga>=3 THEN 1 ELSE 0 END) AS over25,
        SUM(CASE WHEN gf+ga<4 THEN 1 ELSE 0 END) AS under35,
        SUM(CASE WHEN gf+ga>=4 THEN 1 ELSE 0 END) AS over35,
        SUM(CASE WHEN hgf IS NOT NULL AND hga IS NOT NULL AND hgf>hga THEN 1 ELSE 0 END) AS ht_wins,
        SUM(CASE WHEN hgf IS NOT NULL AND hga IS NOT NULL AND hgf=hga THEN 1 ELSE 0 END) AS ht_draws,
        SUM(CASE WHEN hgf IS NOT NULL AND hga IS NOT NULL AND hgf<hga THEN 1 ELSE 0 END) AS ht_losses,
        SUM(CASE WHEN hgf IS NOT NULL AND hga IS NOT NULL THEN 1 ELSE 0 END) AS ht_played
      FROM perspectives WHERE instr(exor_tr_lower(team), exor_tr_lower(?1))>0 GROUP BY league,season,team
      ORDER BY league COLLATE NOCASE,season DESC,team COLLATE NOCASE
    "#;
    let mut statement = connection.prepare(sql).map_err(|e| e.to_string())?;
    let rows = statement
        .query_map((team, league_filter), |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, i64>(5)?,
                row.get::<_, i64>(6)?,
                row.get::<_, i64>(7)?,
                row.get::<_, i64>(8)?,
                row.get::<_, i64>(9)?,
                row.get::<_, i64>(10)?,
                row.get::<_, i64>(11)?,
                row.get::<_, i64>(12)?,
                row.get::<_, i64>(13)?,
                row.get::<_, i64>(14)?,
                row.get::<_, i64>(15)?,
                row.get::<_, i64>(16)?,
                row.get::<_, i64>(17)?,
                row.get::<_, i64>(18)?,
                row.get::<_, i64>(19)?,
                row.get::<_, i64>(20)?,
                row.get::<_, i64>(21)?,
                row.get::<_, i64>(22)?,
                row.get::<_, i64>(23)?,
                row.get::<_, i64>(24)?,
                row.get::<_, i64>(25)?,
                row.get::<_, i64>(26)?,
            ))
        })
        .map_err(|e| e.to_string())?;
    let mut groups = Vec::new();
    for row in rows {
        let (
            league,
            season,
            team,
            played,
            home,
            away,
            w,
            d,
            l,
            home_w,
            home_d,
            home_l,
            away_w,
            away_d,
            away_l,
            by,
            bn,
            u15,
            o15,
            u25,
            o25,
            u35,
            o35,
            hw,
            hd,
            hl,
            hp,
        ) = row.map_err(|e| e.to_string())?;
        groups.push(format!(
          "{{\"league\":{},\"season\":{},\"team\":{},\"played\":{played},\"home_played\":{home},\"away_played\":{away},\"wins\":{w},\"draws\":{d},\"losses\":{l},\"home_wins\":{home_w},\"home_draws\":{home_d},\"home_losses\":{home_l},\"away_wins\":{away_w},\"away_draws\":{away_d},\"away_losses\":{away_l},\"btts_yes\":{by},\"btts_no\":{bn},\"under15\":{u15},\"over15\":{o15},\"under25\":{u25},\"over25\":{o25},\"under35\":{u35},\"over35\":{o35},\"ht_wins\":{hw},\"ht_draws\":{hd},\"ht_losses\":{hl},\"ht_played\":{hp}}}",
          json_string(&league),json_string(&season),json_string(&team)
        ));
    }
    Ok(HttpResponse::json(
        200,
        format!(
            "{{\"matches_scanned\":{scanned_matches},\"groups\":[{}]}}",
            groups.join(",")
        ),
        origin,
    ))
}

fn team_organization_audit(
    connection: &Connection,
    parameters: &HashMap<String, String>,
    origin: Option<String>,
) -> Result<HttpResponse, String> {
    let started = std::time::Instant::now();
    let ordinal = |names: &[&str]| -> Result<i64, String> {
        connection
            .query_row(
                &format!(
                    "SELECT source_ordinal FROM source_columns
                     WHERE name IN ({})
                     ORDER BY CASE name WHEN '{}' THEN 0 ELSE 1 END
                     LIMIT 1",
                    names.iter().map(|_| "?").collect::<Vec<_>>().join(","),
                    names[0]
                ),
                params_from_iter(names.iter()),
                |row| row.get(0),
            )
            .map_err(|error| format!("Kaynak sütunu bulunamadı ({}): {error}", names.join("/")))
    };

    let league = ordinal(&["Lig", "Lig/Sezon"])?;
    let home = ordinal(&["Ev Sahibi"])?;
    let away = ordinal(&["Deplasman"])?;
    let league_col = format!("c{league:03}");
    let home_col = format!("c{home:03}");
    let away_col = format!("c{away:03}");
    let team_filter = parameters
        .get("team")
        .map(|value| value.trim())
        .filter(|value| !value.is_empty());

    let limit = parse_optional_number::<usize>(parameters, "limit")?
        .unwrap_or(250)
        .clamp(1, 1000);
    let offset = parse_optional_number::<usize>(parameters, "offset")?.unwrap_or(0);

    if parameters.get("details").map(String::as_str) == Some("all") {
        let cte = format!(
            "WITH team_rows AS (
                SELECT TRIM(COALESCE(\"{home_col}\",'')) AS team,
                       TRIM(COALESCE(\"{league_col}\",'')) AS league
                FROM match_source_values
                WHERE TRIM(COALESCE(\"{home_col}\",'')) <> ''
                  AND TRIM(COALESCE(\"{league_col}\",'')) <> ''
                UNION ALL
                SELECT TRIM(COALESCE(\"{away_col}\",'')) AS team,
                       TRIM(COALESCE(\"{league_col}\",'')) AS league
                FROM match_source_values
                WHERE TRIM(COALESCE(\"{away_col}\",'')) <> ''
                  AND TRIM(COALESCE(\"{league_col}\",'')) <> ''
            ), team_leagues AS (
                SELECT team, league, COUNT(*) AS match_appearances
                FROM team_rows
                GROUP BY team, league
            )"
        );
        let total_pairs: i64 = connection
            .query_row(
                &format!("{cte} SELECT COUNT(*) FROM team_leagues"),
                [],
                |row| row.get(0),
            )
            .map_err(|error| error.to_string())?;
        let sql = format!(
            "{cte}
             SELECT team, league, match_appearances
             FROM team_leagues
             ORDER BY team COLLATE NOCASE, match_appearances DESC, league COLLATE NOCASE
             LIMIT ?1 OFFSET ?2"
        );
        let mut statement = connection
            .prepare(&sql)
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map((limit as i64, offset as i64), |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                ))
            })
            .map_err(|error| error.to_string())?;
        let mut items = Vec::new();
        for row in rows {
            let (team, title, count) = row.map_err(|error| error.to_string())?;
            items.push(format!(
                "{{\"team\":{},\"raw_title\":{},\"match_appearances\":{count}}}",
                json_string(&team),
                json_string(&title)
            ));
        }
        let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
        return Ok(HttpResponse::json(
            200,
            format!(
                "{{\"mode\":\"all_team_leagues\",\"total_pairs\":{total_pairs},\"limit\":{limit},\"offset\":{offset},\"returned\":{},\"elapsed_ms\":{elapsed_ms:.3},\"items\":[{}]}}",
                items.len(),
                items.join(",")
            ),
            origin,
        ));
    }

    if let Some(team) = team_filter {
        let sql = format!(
            "SELECT league, COUNT(*) AS matches
             FROM (
                 SELECT TRIM(COALESCE(\"{league_col}\",'')) AS league
                 FROM match_source_values
                 WHERE TRIM(COALESCE(\"{home_col}\",'')) = ?1
                   AND TRIM(COALESCE(\"{league_col}\",'')) <> ''
                 UNION ALL
                 SELECT TRIM(COALESCE(\"{league_col}\",'')) AS league
                 FROM match_source_values
                 WHERE TRIM(COALESCE(\"{away_col}\",'')) = ?1
                   AND TRIM(COALESCE(\"{league_col}\",'')) <> ''
             )
             GROUP BY league
             ORDER BY matches DESC, league COLLATE NOCASE"
        );
        let mut statement = connection
            .prepare(&sql)
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([team], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
            })
            .map_err(|error| error.to_string())?;
        let mut items = Vec::new();
        let mut appearances = 0i64;
        for row in rows {
            let (title, count) = row.map_err(|error| error.to_string())?;
            appearances += count;
            items.push(format!(
                "{{\"raw_title\":{},\"match_count\":{count}}}",
                json_string(&title)
            ));
        }
        let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
        return Ok(HttpResponse::json(
            200,
            format!(
                "{{\"mode\":\"team_leagues\",\"team\":{},\"match_appearances\":{appearances},\"raw_league_titles\":{},\"elapsed_ms\":{elapsed_ms:.3},\"items\":[{}]}}",
                json_string(team),
                items.len(),
                items.join(",")
            ),
            origin,
        ));
    }

    let cte = format!(
        "WITH team_rows AS (
            SELECT TRIM(COALESCE(\"{home_col}\",'')) AS team,
                   TRIM(COALESCE(\"{league_col}\",'')) AS league
            FROM match_source_values
            WHERE TRIM(COALESCE(\"{home_col}\",'')) <> ''
              AND TRIM(COALESCE(\"{league_col}\",'')) <> ''
            UNION ALL
            SELECT TRIM(COALESCE(\"{away_col}\",'')) AS team,
                   TRIM(COALESCE(\"{league_col}\",'')) AS league
            FROM match_source_values
            WHERE TRIM(COALESCE(\"{away_col}\",'')) <> ''
              AND TRIM(COALESCE(\"{league_col}\",'')) <> ''
        ), team_summary AS (
            SELECT team, COUNT(*) AS match_appearances,
                   COUNT(DISTINCT league) AS raw_league_titles
            FROM team_rows
            GROUP BY team
        )"
    );
    let total_teams: i64 = connection
        .query_row(
            &format!("{cte} SELECT COUNT(*) FROM team_summary"),
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    let sql = format!(
        "{cte}
         SELECT team, match_appearances, raw_league_titles
         FROM team_summary
         ORDER BY team COLLATE NOCASE
         LIMIT ?1 OFFSET ?2"
    );
    let mut statement = connection
        .prepare(&sql)
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map((limit as i64, offset as i64), |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, i64>(2)?,
            ))
        })
        .map_err(|error| error.to_string())?;
    let mut items = Vec::new();
    for row in rows {
        let (team, appearances, titles) = row.map_err(|error| error.to_string())?;
        items.push(format!(
            "{{\"team\":{},\"match_appearances\":{appearances},\"raw_league_titles\":{titles}}}",
            json_string(&team)
        ));
    }
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
    Ok(HttpResponse::json(
        200,
        format!(
            "{{\"mode\":\"teams\",\"total_teams\":{total_teams},\"limit\":{limit},\"offset\":{offset},\"returned\":{},\"elapsed_ms\":{elapsed_ms:.3},\"items\":[{}]}}",
            items.len(),
            items.join(",")
        ),
        origin,
    ))
}

fn league_inventory(
    connection: &Connection,
    origin: Option<String>,
) -> Result<HttpResponse, String> {
    let ordinal: i64 = connection
        .query_row(
            "SELECT source_ordinal FROM source_columns
             WHERE name IN ('Lig', 'Lig/Sezon')
             ORDER BY CASE name WHEN 'Lig' THEN 0 ELSE 1 END
             LIMIT 1",
            [],
            |row| row.get(0),
        )
        .map_err(|error| format!("Lig sütunu bulunamadı: {error}"))?;

    let column = format!("c{ordinal:03}");
    let sql = format!(
        "SELECT TRIM(COALESCE(\"{column}\",'')) AS league, COUNT(*) AS matches
         FROM match_source_values
         WHERE TRIM(COALESCE(\"{column}\",'')) <> ''
         GROUP BY TRIM(COALESCE(\"{column}\",''))
         ORDER BY league COLLATE NOCASE"
    );

    let mut statement = connection
        .prepare(&sql)
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })
        .map_err(|error| error.to_string())?;

    let mut items = Vec::new();
    let mut total_matches = 0i64;
    for row in rows {
        let (league, matches) = row.map_err(|error| error.to_string())?;
        total_matches += matches;
        items.push(format!(
            "{{\"raw_title\":{},\"match_count\":{}}}",
            json_string(&league),
            matches
        ));
    }

    let distinct_titles = items.len();
    Ok(HttpResponse::json(
        200,
        format!(
            "{{\"archive_rows\":{total_matches},\"distinct_league_titles\":{distinct_titles},\"items\":[{}]}}",
            items.join(",")
        ),
        origin,
    ))
}

fn source_benchmark(
    connection: &Connection,
    origin: Option<String>,
    memory_engine: Option<&ArsivMotoru>,
) -> Result<HttpResponse, String> {
    let started = std::time::Instant::now();
    let columns = {
        let mut statement = connection
            .prepare("SELECT source_ordinal, name FROM source_columns ORDER BY source_ordinal")
            .map_err(|error| error.to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|error| error.to_string())?;
        let mut columns = Vec::new();
        for row in rows {
            columns.push(row.map_err(|error| error.to_string())?);
        }
        columns
    };
    let archive_matches: i64 = connection
        .query_row("SELECT COUNT(*) FROM match_source_values", [], |row| {
            row.get(0)
        })
        .map_err(|error| error.to_string())?;

    // Select one representative value from the full in-memory dictionary.
    // The non-RAM fallback scans the full source table without a row cap.
    let mut samples = vec![None::<String>; columns.len()];
    if let Some(engine) = memory_engine {
        for (index, (ordinal, _)) in columns.iter().enumerate() {
            samples[index] = engine
                .benchmark_sample(*ordinal as usize)
                .map(str::to_string);
        }
    } else {
        let selected_sql = columns
            .iter()
            .map(|(ordinal, _)| format!("c{ordinal:03}"))
            .collect::<Vec<_>>()
            .join(", ");
        let sample_sql =
            format!("SELECT {selected_sql} FROM match_source_values ORDER BY match_id");
        let mut statement = connection
            .prepare(&sample_sql)
            .map_err(|error| error.to_string())?;
        let mut rows = statement.query([]).map_err(|error| error.to_string())?;
        while let Some(row) = rows.next().map_err(|error| error.to_string())? {
            for (index, sample) in samples.iter_mut().enumerate() {
                if sample.is_some() {
                    continue;
                }
                let value = row
                    .get::<_, Option<String>>(index)
                    .map_err(|error| error.to_string())?;
                if let Some(value) = value.filter(|value| !value.trim().is_empty()) {
                    *sample = Some(value);
                }
            }
            if samples.iter().all(Option::is_some) {
                break;
            }
        }
    }

    let has_odds_values =
        table_exists(connection, "odds_values").map_err(|error| error.to_string())?;
    let mut results = Vec::with_capacity(columns.len());
    for ((ordinal, name), sample) in columns.iter().zip(samples.iter()) {
        let Some(sample) = sample.as_deref() else {
            results.push(format!(
                "{{\"ordinal\":{ordinal},\"name\":{},\"mode\":\"Veri yok\",\"sample\":\"\",\"matches\":0,\"elapsed_ms\":0.0}}",
                json_string(name)
            ));
            continue;
        };

        let normalized = exor_engine::tr_lower(sample);
        let market_ordinal: Option<i64> = if has_odds_values {
            connection
                .query_row(
                    "SELECT ordinal FROM market_columns WHERE source_ordinal = ?1 LIMIT 1",
                    [*ordinal],
                    |row| row.get(0),
                )
                .ok()
        } else {
            None
        };
        let sample_number = sample
            .trim()
            .replace(',', ".")
            .parse::<f64>()
            .ok()
            .filter(|value| value.is_finite() && *value > 0.0);
        let started_column = std::time::Instant::now();
        let indexed_ordinal = market_ordinal.filter(|value| (0..256).contains(value));
        let (matches, mode) = if let Some(engine) = memory_engine {
            if let Some(sample_value) = sample_number {
                if let Some(count) =
                    engine.benchmark(*ordinal, sample_value * 0.9, sample_value * 1.1)
                {
                    (count, "RAM · oran belleği · tüm arşiv")
                } else if let Some(count) = engine.benchmark_source_numeric(
                    *ordinal,
                    sample_value * 0.9,
                    sample_value * 1.1,
                ) {
                    (count, "RAM · sayısal sütun belleği · tüm arşiv")
                } else {
                    return Err(format!(
                        "{} sayısal sütunu RAM benchmark'ında bulunamadı.",
                        name
                    ));
                }
            } else if let Some(count) = engine.benchmark_text(*ordinal, sample) {
                (count, "RAM · metin · tüm arşiv")
            } else {
                return Err(format!(
                    "{} sütunu RAM metin benchmark'ında bulunamadı.",
                    name
                ));
            }
        } else if let (Some(ordinal), Some(sample_value)) = (indexed_ordinal, sample_number) {
            let min_value = sample_value * 0.9;
            let max_value = sample_value * 1.1;
            let count = connection.query_row(
                "SELECT COUNT(*) FROM odds_values WHERE ordinal = ?1 AND value >= ?2 AND value <= ?3",
                rusqlite::params![ordinal, min_value, max_value], |row| row.get::<_, i64>(0)
            ).map_err(|error| error.to_string())?;
            (count, "Oran B-tree · tüm arşiv")
        } else {
            let column = format!("c{ordinal:03}");
            let sql = format!("SELECT COUNT(*) FROM match_source_values WHERE instr(exor_tr_lower(COALESCE(\"{column}\",'')), ?1) > 0");
            let count = connection
                .query_row(&sql, [&normalized], |row| row.get::<_, i64>(0))
                .map_err(|error| error.to_string())?;
            (count, "Metin · tüm arşiv")
        };
        let elapsed_ms = started_column.elapsed().as_secs_f64() * 1000.0;
        let sample_preview = sample.chars().take(72).collect::<String>();
        results.push(format!(
            "{{\"ordinal\":{ordinal},\"name\":{},\"mode\":{},\"sample\":{},\"matches\":{matches},\"elapsed_ms\":{elapsed_ms:.3}}}",
            json_string(name),
            json_string(mode),
            json_string(&sample_preview)
        ));
    }

    results.sort_by(|left, right| {
        let elapsed = |item: &str| {
            item.split("\"elapsed_ms\":")
                .nth(1)
                .and_then(|value| value.split('}').next())
                .and_then(|value| value.parse::<f64>().ok())
                .unwrap_or(0.0)
        };
        elapsed(right)
            .partial_cmp(&elapsed(left))
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
    Ok(HttpResponse::json(
        200,
        format!(
            "{{\"columns\":{},\"archive_matches\":{archive_matches},\"sample_rows\":{archive_matches},\"elapsed_ms\":{elapsed_ms:.3},\"results\":[{}]}}",
            columns.len(),
            results.join(",")
        ),
        origin,
    ))
}

#[cfg(test)]
fn handle_request(
    method: &str,
    target: &str,
    origin: Option<&str>,
    connection: &Connection,
    database_path: &str,
) -> HttpResponse {
    handle_request_with_memory(method, target, origin, connection, database_path, None)
}
fn handle_request_with_memory(
    method: &str,
    target: &str,
    origin: Option<&str>,
    connection: &Connection,
    database_path: &str,
    memory_engine: Option<&RwLock<Option<Arc<ArsivMotoru>>>>,
) -> HttpResponse {
    let allowed_origin = origin
        .filter(|value| ALLOWED_ORIGINS.contains(value))
        .map(str::to_string);

    if origin.is_some() && allowed_origin.is_none() {
        return error_response(403, "Bu kaynak için CORS izni verilmedi.", None);
    }

    if method == "OPTIONS" {
        return HttpResponse::new(204, String::new(), allowed_origin);
    }

    if method != "GET" {
        return error_response(405, "Yalnızca GET ve OPTIONS desteklenir.", allowed_origin);
    }

    let path = target.split('?').next().unwrap_or(target);

    match path {
        "/health" | "/api/health" => HttpResponse::json(
            200,
            format!(
                "{{\"status\":\"ok\",\"service\":\"exor-rust-engine\",\"database\":{}}}",
                json_string(database_path)
            ),
            allowed_origin,
        ),
        "/api/archive/meta" => {
            match archive_metadata(connection, database_path, allowed_origin.clone()) {
                Ok(response) => response,
                Err(error) => error_response(500, &error.to_string(), allowed_origin),
            }
        }
        "/api/source-columns" => match source_columns(connection, allowed_origin.clone()) {
            Ok(response) => response,
            Err(error) => error_response(500, &error.to_string(), allowed_origin),
        },
        "/api/motor-durumu" => {
            let info = memory_engine
                .and_then(|lock| {
                    lock.read().ok().map(|g| {
                        g.as_ref().map(|e| {
                            (
                                e.row_count,
                                e.odds_count,
                                e.memory_bytes,
                                e.odds.len(),
                                e.source_names.len(),
                                e.source_value_count,
                                e.source_memory_bytes,
                            )
                        })
                    })
                })
                .flatten();
            if let Some((m, o, b, c, sc, sv, sm)) = info {
                HttpResponse::json(200,format!("{{\"ready\":true,\"matches\":{m},\"odds_values\":{o},\"memory_bytes\":{b},\"columns\":{c},\"source_columns\":{sc},\"source_values\":{sv},\"source_memory_bytes\":{sm}}}"),allowed_origin)
            } else {
                HttpResponse::json(200,"{\"ready\":false,\"matches\":0,\"odds_values\":0,\"memory_bytes\":0,\"columns\":0}".into(),allowed_origin)
            }
        }
        "/api/motoru-hazirla" => {
            if let Some(lock) = memory_engine {
                match lock.write() {
                    Ok(mut guard) => {
                        if let Some(e) = guard.as_ref() {
                            HttpResponse::json(200,format!("{{\"ready\":true,\"already_ready\":true,\"matches\":{},\"odds_values\":{},\"memory_bytes\":{},\"columns\":{},\"source_columns\":{},\"source_values\":{},\"source_memory_bytes\":{}}}",e.row_count,e.odds_count,e.memory_bytes,e.odds.len(),e.source_names.len(),e.source_value_count,e.source_memory_bytes),allowed_origin)
                        } else {
                            match ArsivMotoru::load(connection) {
                                Ok(e) => {
                                    let body=format!("{{\"ready\":true,\"already_ready\":false,\"matches\":{},\"odds_values\":{},\"memory_bytes\":{},\"columns\":{},\"source_columns\":{},\"source_values\":{},\"source_memory_bytes\":{}}}",e.row_count,e.odds_count,e.memory_bytes,e.odds.len(),e.source_names.len(),e.source_value_count,e.source_memory_bytes);
                                    *guard = Some(Arc::new(e));
                                    HttpResponse::json(200, body, allowed_origin)
                                }
                                Err(e) => error_response(500, &e, allowed_origin),
                            }
                        }
                    }
                    Err(_) => {
                        error_response(500, "RAM motoru kilidi kullanılamıyor.", allowed_origin)
                    }
                }
            } else {
                error_response(503, "RAM motoru kullanılamıyor.", allowed_origin)
            }
        }
        "/api/team-organization-audit" => {
            let parameters = match parse_query_parameters(target) {
                Ok(parameters) => parameters,
                Err(error) => return error_response(400, &error, allowed_origin),
            };
            match team_organization_audit(connection, &parameters, allowed_origin.clone()) {
                Ok(response) => response,
                Err(error) => error_response(500, &error, allowed_origin),
            }
        }
        "/api/league-inventory" => match league_inventory(connection, allowed_origin.clone()) {
            Ok(response) => response,
            Err(error) => error_response(500, &error, allowed_origin),
        },
        "/api/source-benchmark" => {
            let engine = memory_engine.and_then(|l| l.read().ok()?.as_ref().cloned());
            match source_benchmark(connection, allowed_origin.clone(), engine.as_deref()) {
                Ok(r) => r,
                Err(e) => error_response(500, &e, allowed_origin),
            }
        }
        "/api/team-performance" => {
            let parameters = match parse_query_parameters(target) {
                Ok(parameters) => parameters,
                Err(error) => return error_response(400, &error, allowed_origin),
            };
            match team_performance(connection, &parameters, allowed_origin.clone()) {
                Ok(response) => response,
                Err(error) => error_response(500, &error, allowed_origin),
            }
        }
        "/api/source-query" => {
            let parameters = match parse_query_parameters(target) {
                Ok(parameters) => parameters,
                Err(error) => return error_response(400, &error, allowed_origin),
            };
            let engine = memory_engine.and_then(|l| l.read().ok()?.as_ref().cloned());
            match source_query(
                connection,
                &parameters,
                allowed_origin.clone(),
                engine.as_deref(),
            ) {
                Ok(r) => r,
                Err(e) => error_response(400, &e, allowed_origin),
            }
        }
        "/api/oran-kesif/frequency" => {
            let parameters = match parse_query_parameters(target) {
                Ok(value) => value,
                Err(error) => return error_response(400, &error, allowed_origin),
            };
            match odds_explorer_frequency(connection, &parameters, allowed_origin.clone()) {
                Ok(response) => response,
                Err(error) => error_response(400, &error, allowed_origin),
            }
        }
        "/api/oran-kesif/sample" => {
            let parameters = match parse_query_parameters(target) {
                Ok(value) => value,
                Err(error) => return error_response(400, &error, allowed_origin),
            };
            match odds_explorer_sample(connection, &parameters, allowed_origin.clone()) {
                Ok(response) => response,
                Err(error) => error_response(400, &error, allowed_origin),
            }
        }
        "/api/markets" => match market_list(connection, allowed_origin.clone()) {
            Ok(response) => response,
            Err(error) => error_response(500, &error.to_string(), allowed_origin),
        },
        "/api/matches" => {
            let parameters = match parse_query_parameters(target) {
                Ok(parameters) => parameters,
                Err(error) => return error_response(400, &error, allowed_origin),
            };
            match match_list(connection, &parameters, allowed_origin.clone()) {
                Ok(response) => response,
                Err(error) => error_response(400, &error, allowed_origin),
            }
        }
        _ if path.starts_with("/api/matches/") && path.ends_with("/odds") => {
            let id_text = path
                .strip_prefix("/api/matches/")
                .and_then(|value| value.strip_suffix("/odds"))
                .unwrap_or("")
                .trim_end_matches('/');
            let match_id = match id_text.parse::<i64>() {
                Ok(id) if id > 0 => id,
                _ => {
                    return error_response(
                        400,
                        "Maç ID geçerli bir pozitif tam sayı olmalıdır.",
                        allowed_origin,
                    )
                }
            };
            match match_odds(connection, match_id, allowed_origin.clone()) {
                Ok(response) => response,
                Err(error) => error_response(500, &error.to_string(), allowed_origin),
            }
        }
        _ => error_response(404, "API yolu bulunamadı.", allowed_origin),
    }
}

fn status_text(status: u16) -> &'static str {
    match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        431 => "Request Header Fields Too Large",
        500 => "Internal Server Error",
        _ => "Error",
    }
}

fn write_response(stream: &mut TcpStream, response: HttpResponse) -> io::Result<()> {
    let body = response.body.as_bytes();
    write!(
        stream,
        "HTTP/1.1 {} {}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nVary: Origin\r\n",
        response.status,
        status_text(response.status),
        body.len()
    )?;

    if let Some(origin) = response.cors_origin {
        write!(
            stream,
            "Access-Control-Allow-Origin: {}\r\nAccess-Control-Allow-Methods: GET, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n",
            origin
        )?;
    }

    stream.write_all(b"\r\n")?;
    stream.write_all(body)?;
    stream.flush()
}

fn serve_connection(
    mut stream: TcpStream,
    connection: &Connection,
    database_path: &str,
    memory_engine: &RwLock<Option<Arc<ArsivMotoru>>>,
) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request_line = String::new();

    if reader.read_line(&mut request_line)? == 0 {
        return Ok(());
    }
    if request_line.len() > MAX_REQUEST_LINE {
        return write_response(
            &mut stream,
            error_response(431, "HTTP istek satırı çok uzun.", None),
        );
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");
    let version = parts.next().unwrap_or("");

    if target.is_empty() || !(version == "HTTP/1.0" || version == "HTTP/1.1") {
        return write_response(
            &mut stream,
            error_response(400, "Geçersiz HTTP istek satırı.", None),
        );
    }

    let mut origin = None;
    let mut header_bytes = 0usize;

    loop {
        let mut line = String::new();
        let bytes = reader.read_line(&mut line)?;
        if bytes == 0 {
            break;
        }
        header_bytes += bytes;
        if header_bytes > MAX_HEADER_BYTES {
            return write_response(
                &mut stream,
                error_response(431, "HTTP başlıkları çok büyük.", None),
            );
        }
        if line == "\r\n" || line == "\n" {
            break;
        }

        if let Some((name, value)) = line.split_once(':') {
            if name.eq_ignore_ascii_case("origin") {
                origin = Some(value.trim().to_string());
            }
        }
    }

    drop(reader);
    let response = handle_request_with_memory(
        method,
        target,
        origin.as_deref(),
        connection,
        database_path,
        Some(memory_engine),
    );
    write_response(&mut stream, response)
}

fn table_exists(connection: &Connection, table: &str) -> rusqlite::Result<bool> {
    connection.query_row(
        "SELECT EXISTS(
            SELECT 1 FROM sqlite_master
            WHERE type = 'table' AND name = ?1
        )",
        [table],
        |row| row.get(0),
    )
}

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<String> = std::env::args().collect();

    let mut project_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    project_root.pop();

    let database_path = args.get(1).map(PathBuf::from).unwrap_or_else(|| {
        project_root
            .join("dist")
            .join("exor-rust-import-candidate.db")
    });

    let bind_address = args.get(2).map(String::as_str).unwrap_or(DEFAULT_BIND);
    let socket_address: SocketAddr = bind_address.parse()?;

    if !matches!(socket_address.ip(), IpAddr::V4(ip) if ip.is_loopback())
        && !matches!(socket_address.ip(), IpAddr::V6(ip) if ip.is_loopback())
    {
        return Err("Güvenlik nedeniyle sunucu yalnızca loopback adresine bağlanabilir.".into());
    }

    if !database_path.is_file() {
        return Err(format!("Aday veritabanı bulunamadı: {}", database_path.display()).into());
    }

    let connection = Connection::open_with_flags(&database_path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    for table in ["matches", "market_columns", "odds_values"] {
        if !table_exists(&connection, table)? {
            return Err(format!("Veritabanında gerekli '{table}' tablosu bulunamadı.").into());
        }
    }

    // RAM motorunu sunucu açılışında otomatik yükle.
    // Yükleme başarısız olursa API, SQLite tabanlı yedek yoluyla çalışmaya devam eder.
    let memory_engine = match ArsivMotoru::load(&connection) {
        Ok(engine) => {
            println!(
                "RAM motoru otomatik yüklendi: {} maç, {} oran, {} kaynak hücresi ({} MB).",
                engine.row_count,
                engine.odds_count,
                engine.source_value_count,
                (engine.memory_bytes + engine.source_memory_bytes) / (1024 * 1024)
            );
            Arc::new(RwLock::new(Some(Arc::new(engine))))
        }
        Err(error) => {
            eprintln!("UYARI: RAM motoru otomatik yüklenemedi: {error}");
            eprintln!("API SQLite yedek yolu ile başlatılacak.");
            Arc::new(RwLock::new(None::<Arc<ArsivMotoru>>))
        }
    };

    let listener = TcpListener::bind(socket_address)?;
    println!("EXOR Rust API hazır: http://{socket_address}");
    println!("Veritabanı (salt okunur): {}", database_path.display());
    println!("Ctrl+C ile durdurabilirsiniz.");

    // Her worker kendi salt-okunur SQLite bağlantısını kullanır.
    // Böylece SQLite sorguları global bir Mutex arkasında seri hale gelmez.
    let worker_count = thread::available_parallelism()
        .map(usize::from)
        .unwrap_or(4)
        .clamp(2, 8);
    let (sender, receiver) = mpsc::sync_channel::<TcpStream>(worker_count * 4);
    let receiver = Arc::new(Mutex::new(receiver));
    let database_path_text = database_path.display().to_string();
    for worker_id in 0..worker_count {
        let worker_receiver = Arc::clone(&receiver);
        let worker_database_path = database_path.clone();
        let worker_database_path_text = database_path_text.clone();
        let worker_memory_engine = Arc::clone(&memory_engine);

        thread::Builder::new()
            .name(format!("exor-api-worker-{worker_id}"))
            .spawn(move || {
                let worker_connection = match Connection::open_with_flags(
                    &worker_database_path,
                    OpenFlags::SQLITE_OPEN_READ_ONLY,
                ) {
                    Ok(connection) => connection,
                    Err(error) => {
                        eprintln!("Worker {worker_id} SQLite bağlantısı açılamadı: {error}");
                        return;
                    }
                };

                loop {
                    // Receiver yalnızca yeni işi dağıtmak için kilitlenir;
                    // HTTP ve SQLite işlemleri kilit dışında paralel yürür.
                    let incoming = {
                        let guard = match worker_receiver.lock() {
                            Ok(guard) => guard,
                            Err(_) => {
                                eprintln!("Worker {worker_id}: iş kuyruğu kilidi bozuldu.");
                                return;
                            }
                        };
                        guard.recv()
                    };

                    match incoming {
                        Ok(stream) => {
                            if let Err(error) = serve_connection(
                                stream,
                                &worker_connection,
                                &worker_database_path_text,
                                &worker_memory_engine,
                            ) {
                                eprintln!("Worker {worker_id} HTTP bağlantı hatası: {error}");
                            }
                        }
                        Err(_) => return,
                    }
                }
            })?;
    }

    println!("Worker sayısı: {worker_count}");
    println!("İstek kuyruğu kapasitesi: {}", worker_count * 4);

    for incoming in listener.incoming() {
        match incoming {
            Ok(stream) => {
                if let Err(error) = sender.send(stream) {
                    eprintln!("İstek worker kuyruğuna gönderilemedi: {error}");
                    break;
                }
            }
            Err(error) => eprintln!("Bağlantı kabul edilemedi: {error}"),
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn team_organization_audit_returns_all_teams_and_exact_team_leagues() {
        let connection = source_connection();
        let all = handle_request(
            "GET",
            "/api/team-organization-audit?limit=10",
            None,
            &connection,
            "memory.db",
        );
        assert_eq!(all.status, 200, "{}", all.body);
        assert!(all.body.contains("\"mode\":\"teams\""));
        assert!(all.body.contains("\"team\":\"Ev A\""));
        assert!(all.body.contains("\"team\":\"Dep A\""));

        let all_details = handle_request(
            "GET",
            "/api/team-organization-audit?details=all&limit=10",
            None,
            &connection,
            "memory.db",
        );
        assert_eq!(all_details.status, 200, "{}", all_details.body);
        assert!(all_details.body.contains("\"mode\":\"all_team_leagues\""));
        assert!(all_details.body.contains("\"raw_title\":\"Lig A\""));

        let detail = handle_request(
            "GET",
            "/api/team-organization-audit?team=Ev%20A",
            None,
            &connection,
            "memory.db",
        );
        assert_eq!(detail.status, 200, "{}", detail.body);
        assert!(detail.body.contains("\"mode\":\"team_leagues\""));
        assert!(detail.body.contains("\"raw_title\":\"Lig A\""));
        assert!(detail.body.contains("\"match_count\":1"));
    }

    #[test]
    fn league_summary_key_matches_sql_season_suffix_rule() {
        assert_eq!(
            league_summary_key(" Premier League 2023/2024 "),
            "Premier League"
        );
        assert_eq!(league_summary_key("Premier League"), "Premier League");
        assert_eq!(league_summary_key("League 2023/24"), "League 2023/24");
        assert_eq!(league_summary_key(""), "");
        assert_eq!(
            league_summary_key("Türkiye Süper Lig 2022/2023"),
            "Türkiye Süper Lig"
        );
    }

    fn test_connection() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        connection
            .execute_batch(
                "CREATE TABLE matches (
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
                CREATE TABLE market_columns (
                    ordinal INTEGER PRIMARY KEY,
                    name TEXT NOT NULL
                );
                CREATE TABLE odds_values (
                    match_id INTEGER NOT NULL,
                    ordinal INTEGER NOT NULL,
                    value REAL NOT NULL,
                    PRIMARY KEY (match_id, ordinal)
                );
                INSERT INTO matches VALUES
                    (1, '2025-01-01', '12:00', 'Lig A', 'Ev A', 'Dep A', 'Ev A - Dep A', '1-0', '2-0', 'FT', 'ext-1', 'code-1', 'https://source/1', 'complete');
                INSERT INTO market_columns VALUES (0, 'Maç Sonucu | 1');
                INSERT INTO odds_values VALUES (1, 0, 1.85);",
            )
            .unwrap();
        connection
    }

    fn source_connection() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        let source_definitions = (0..394)
            .map(|ordinal| format!("c{ordinal:03} TEXT NOT NULL"))
            .collect::<Vec<_>>()
            .join(", ");
        connection.execute_batch(&format!(
            "CREATE TABLE matches (id INTEGER PRIMARY KEY, score_norm TEXT NOT NULL DEFAULT '', ht_score TEXT NOT NULL DEFAULT '');
             INSERT INTO matches (id, score_norm) VALUES (1, '2-0');
             CREATE TABLE source_columns (source_ordinal INTEGER PRIMARY KEY, name TEXT NOT NULL);
             CREATE TABLE match_source_values (match_id INTEGER PRIMARY KEY REFERENCES matches(id), {source_definitions});"
        )).unwrap();

        let known_headers = [
            "Tarih",
            "Saat",
            "Lig/Sezon",
            "Ev Sahibi",
            "Deplasman",
            "Maç",
            "İY Skor",
            "Skor",
            "Maç Durumu",
            "Maç ID",
            "İddaa Kodu",
            "Kaynak URL",
            "Arşiv Sayfa Durumu",
            "Maç Sonucu | 1",
        ];
        for ordinal in 0..394 {
            let name = known_headers
                .get(ordinal)
                .map(|value| value.to_string())
                .unwrap_or_else(|| format!("Metadata {ordinal}"));
            connection
                .execute(
                    "INSERT INTO source_columns (source_ordinal, name) VALUES (?1, ?2)",
                    (ordinal as i64, name),
                )
                .unwrap();
        }

        let columns = (0..394)
            .map(|ordinal| format!("c{ordinal:03}"))
            .collect::<Vec<_>>()
            .join(", ");
        let placeholders = (0..395).map(|_| "?").collect::<Vec<_>>().join(", ");
        let sql = format!(
            "INSERT INTO match_source_values (match_id, {columns}) VALUES ({placeholders})"
        );
        let mut values = Vec::with_capacity(395);
        values.push(Value::Integer(1));
        for ordinal in 0..394 {
            let value = match ordinal {
                0 => "2025-01-01".to_string(),
                1 => "12:00".to_string(),
                2 => "Lig A".to_string(),
                3 => "Ev A".to_string(),
                4 => "Dep A".to_string(),
                13 => "1.85".to_string(),
                393 => "tail-value".to_string(),
                _ => String::new(),
            };
            values.push(Value::Text(value));
        }
        connection
            .execute(&sql, params_from_iter(values.iter()))
            .unwrap();
        connection
    }

    #[test]
    fn source_column_api_filters_and_returns_the_394th_source_column() {
        let connection = source_connection();
        let columns = handle_request("GET", "/api/source-columns", None, &connection, "memory.db");
        assert_eq!(columns.status, 200);
        assert!(columns
            .body
            .contains(r#""ordinal":393,"name":"Metadata 393""#));

        let result = handle_request(
            "GET",
            "/api/source-query?filter.393=tail-value&filter_min.13=1.8&filter_max.13=1.9&sort_ordinal=393&direction=asc&limit=20",
            None,
            &connection,
            "memory.db",
        );
        assert_eq!(result.status, 200, "{}", result.body);
        assert!(result.body.contains(r#""total":1"#));
        assert!(result.body.contains("tail-value"));
        assert!(result.body.contains(r#""name":"Metadata 393""#));
    }

    #[test]
    fn source_query_uses_metadata_fts_for_source_label_substrings() {
        let connection = source_connection();
        connection
            .execute_batch(
                "UPDATE source_columns SET name = 'Kaynak' WHERE source_ordinal = 393;
             UPDATE match_source_values SET c393 = 'Eski Arşiv' WHERE match_id = 1;
             CREATE VIRTUAL TABLE matches_metadata_fts USING fts5(
                match_date, match_time, league, home_team, away_team, match_name,
                ht_score, score, match_status, external_match_id, iddaa_code,
                source_url, archive_status, source_label,
                content='',
                tokenize='trigram case_sensitive 1'
             );
             INSERT INTO matches_metadata_fts (rowid, source_label)
             VALUES (1, 'eski arşiv');",
            )
            .unwrap();

        let response = handle_request(
            "GET",
            "/api/source-query?filter.393=Eski+Ar%C5%9Fiv",
            None,
            &connection,
            "candidate.db",
        );
        assert_eq!(response.status, 200, "{}", response.body);
        assert!(response.body.contains(r#""total":1"#));
        assert!(response.body.contains("Eski Arşiv"));
    }

    #[test]
    fn source_query_uses_metadata_fts_for_match_name_substrings() {
        let connection = source_connection();
        connection
            .execute_batch(
                "UPDATE match_source_values
             SET c005 = 'Gençlerbirliği vs Başakşehir FK'
             WHERE match_id = 1;
             CREATE VIRTUAL TABLE matches_metadata_fts USING fts5(
                match_date, match_time, league, home_team, away_team, match_name,
                ht_score, score, match_status, external_match_id, iddaa_code,
                source_url, archive_status,
                content='',
                tokenize='trigram case_sensitive 1'
             );
             INSERT INTO matches_metadata_fts (rowid, match_name)
             VALUES (1, 'gençlerbirliği vs başakşehir fk');",
            )
            .unwrap();

        let response = handle_request(
            "GET",
            "/api/source-query?filter.5=Gen%C3%A7lerbirli%C4%9Fi",
            None,
            &connection,
            "candidate.db",
        );
        assert_eq!(response.status, 200, "{}", response.body);
        assert!(response.body.contains(r#""total":1"#));
        assert!(response.body.contains("Gençlerbirliği vs Başakşehir FK"));
    }

    #[test]
    fn http_connection_serves_health_and_local_cors_headers() {
        use std::io::Read;
        use std::thread;

        let connection = test_connection();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap();

        let worker = thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let memory_engine = RwLock::new(None);
            serve_connection(stream, &connection, "candidate.db", &memory_engine).unwrap();
        });

        let mut client = TcpStream::connect(address).unwrap();
        client
            .write_all(
                b"GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: http://localhost:8000\r\n\r\n",
            )
            .unwrap();

        let mut response = String::new();
        client.read_to_string(&mut response).unwrap();
        worker.join().unwrap();

        assert!(response.starts_with("HTTP/1.1 200 OK"));
        assert!(response.contains("Access-Control-Allow-Origin: http://localhost:8000"));
        assert!(response.contains("\"status\":\"ok\""));
    }

    #[test]
    fn query_parameters_decode_turkish_utf8_and_plus_spaces() {
        let parameters =
            parse_query_parameters("/api/matches?home_team=%C4%B0stanbulspor&league=Lig+A")
                .unwrap();
        assert_eq!(parameters.get("home_team").unwrap(), "İstanbulspor");
        assert_eq!(parameters.get("league").unwrap(), "Lig A");
    }

    #[test]
    fn query_parameters_reject_malformed_and_duplicate_values() {
        assert!(parse_query_parameters("/api/matches?team=%Q0").is_err());
        assert!(parse_query_parameters("/api/matches?team=a&team=b").is_err());
    }

    #[test]
    fn query_parameter_builder_validates_sort_and_odds() {
        let parameters = HashMap::from([
            ("sort".to_string(), "league".to_string()),
            ("direction".to_string(), "desc".to_string()),
            ("odds_ordinal".to_string(), "0".to_string()),
            ("odds_min".to_string(), "1.5".to_string()),
            ("limit".to_string(), "25".to_string()),
            ("offset".to_string(), "50".to_string()),
            ("score".to_string(), "2–0".to_string()),
            ("ht_score".to_string(), "1:0".to_string()),
        ]);
        let (filter, sort, direction, limit, offset) = parse_match_query(&parameters).unwrap();
        assert_eq!(filter.odds.unwrap().min, Some(1.5));
        assert_eq!(filter.score.as_deref(), Some("2–0"));
        assert_eq!(filter.ht_score.as_deref(), Some("1:0"));
        assert!(matches!(sort, SortField::League));
        assert!(matches!(direction, SortDirection::Desc));
        assert_eq!(limit, 25);
        assert_eq!(offset, 50);

        let invalid = HashMap::from([("sort".to_string(), "raw_sql".to_string())]);
        assert!(parse_match_query(&invalid).is_err());
    }

    #[test]
    fn query_parameter_builder_exposes_archive_candidate_and_missing_odds_filters() {
        let parameters = HashMap::from([
            ("filter.Lig/Sezon".to_string(), "Türkiye".to_string()),
            ("candidate_market".to_string(), "Maç Sonucu | 1".to_string()),
            ("missing_odds_only".to_string(), "true".to_string()),
        ]);
        let (filter, _, _, _, _) = parse_match_query(&parameters).unwrap();
        assert_eq!(
            filter.column_filters,
            vec![("Lig/Sezon".to_string(), "Türkiye".to_string())]
        );
        assert_eq!(filter.candidate_market.as_deref(), Some("Maç Sonucu | 1"));
        assert!(filter.missing_odds_only);
    }

    #[test]
    fn json_encoder_escapes_control_characters_and_quotes() {
        assert_eq!(json_string("A\"B\\C\nD"), "\"A\\\"B\\\\C\\nD\"");
    }

    #[test]
    fn team_performance_endpoint_aggregates_all_matches_by_league_season_and_team() {
        let connection = test_connection();
        let response = handle_request(
            "GET",
            "/api/team-performance?team=Ev+A",
            None,
            &connection,
            "candidate.db",
        );
        assert_eq!(response.status, 200, "{}", response.body);
        assert!(response.body.contains(r#""team":"Ev A""#));
        assert!(response.body.contains(r#""played":1"#));
        assert!(response.body.contains(r#""wins":1"#));
        assert!(response.body.contains(r#""ht_played":1"#));
        assert!(response.body.contains(r#""over15":1"#));
    }

    #[test]
    fn health_and_archive_metadata_endpoints_return_json() {
        let connection = test_connection();
        let health = handle_request("GET", "/health", None, &connection, "candidate.db");
        assert_eq!(health.status, 200);
        assert!(health.body.contains("\"status\":\"ok\""));

        let metadata = handle_request(
            "GET",
            "/api/archive/meta",
            None,
            &connection,
            "candidate.db",
        );
        assert_eq!(metadata.status, 200);
        assert!(metadata.body.contains("\"matches\":1"));
        assert!(metadata.body.contains("\"normalized_odds\":1"));
        assert!(metadata.body.contains("\"import_metadata\":null"));
    }

    #[test]
    fn archive_metadata_exposes_import_provenance_when_available() {
        let connection = test_connection();
        connection
            .execute_batch(
                "CREATE TABLE engine_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 INSERT INTO engine_metadata VALUES
                    ('schema_version', '1'),
                    ('source_filename', 'birlesik.csv'),
                    ('source_fingerprint_algorithm', 'fnv1a64-v1'),
                    ('source_fingerprint', '0123456789abcdef'),
                    ('source_size_bytes', '123456'),
                    ('source_record_count', '5'),
                    ('imported_match_count', '4'),
                    ('imported_at_unix_seconds', '1760000000');",
            )
            .unwrap();

        let response = handle_request(
            "GET",
            "/api/archive/meta",
            None,
            &connection,
            "candidate.db",
        );

        assert_eq!(response.status, 200);
        assert!(response.body.contains("\"schema_version\":1"));
        assert!(response
            .body
            .contains("\"source_filename\":\"birlesik.csv\""));
        assert!(response
            .body
            .contains("\"source_fingerprint\":\"0123456789abcdef\""));
        assert!(response.body.contains("\"source_size_bytes\":123456"));
        assert!(response.body.contains("\"imported_match_count\":4"));
    }

    #[test]
    fn matches_endpoint_returns_filtered_paged_records() {
        let connection = test_connection();
        let response = handle_request(
            "GET",
            "/api/matches?date_from=2025-01-01&score=2-0&ht_score=1-0&odds_ordinal=0&odds_min=1.5&limit=10",
            None,
            &connection,
            "candidate.db",
        );
        assert_eq!(response.status, 200);
        assert!(response.body.contains("\"total\":1"));
        assert!(response.body.contains("\"home_team\":\"Ev A\""));
        assert!(response.body.contains("\"match_name\":\"Ev A - Dep A\""));
        assert!(response.body.contains("\"matched_odds\":1.85"));
    }

    #[test]
    fn matches_endpoint_can_include_all_normalized_odds_for_each_page_row() {
        let connection = test_connection();
        let response = handle_request(
            "GET",
            "/api/matches?include_odds=1&limit=10",
            None,
            &connection,
            "candidate.db",
        );
        assert_eq!(response.status, 200);
        assert!(response
            .body
            .contains(r#""odds":[{"ordinal":0,"market":"Maç Sonucu | 1","value":1.85}]"#));
    }

    #[test]
    fn match_odds_endpoint_returns_normalized_market_values() {
        let connection = test_connection();
        let response = handle_request(
            "GET",
            "/api/matches/1/odds",
            None,
            &connection,
            "candidate.db",
        );
        assert_eq!(response.status, 200);
        assert!(response.body.contains("\"market\":\"Maç Sonucu | 1\""));
        assert!(response.body.contains("\"value\":1.85"));

        let missing = handle_request(
            "GET",
            "/api/matches/999/odds",
            None,
            &connection,
            "candidate.db",
        );
        assert_eq!(missing.status, 404);
    }

    #[test]
    fn server_rejects_untrusted_origins_and_non_get_methods() {
        let connection = test_connection();
        let blocked = handle_request(
            "GET",
            "/health",
            Some("https://attacker.example"),
            &connection,
            "candidate.db",
        );
        assert_eq!(blocked.status, 403);

        let method = handle_request("POST", "/health", None, &connection, "candidate.db");
        assert_eq!(method.status, 405);

        let preflight = handle_request(
            "OPTIONS",
            "/api/matches",
            Some("http://localhost:8000"),
            &connection,
            "candidate.db",
        );
        assert_eq!(preflight.status, 204);
        assert_eq!(
            preflight.cors_origin.as_deref(),
            Some("http://localhost:8000")
        );
    }
    #[test]
    fn matches_endpoint_applies_team_and_partial_league_filters() {
        let connection = test_connection();
        connection.execute(
            "INSERT INTO matches VALUES
                (2, '2025-01-02', '13:00', 'Türkiye Süper Lig', 'Galatasaray', 'Takım B', 'Galatasaray - Takım B', '', '', '', '', '', '', ''),
                (3, '2025-01-03', '14:00', 'Türkiye 1. Lig', 'Takım C', 'Galatasaray', 'Takım C - Galatasaray', '', '', '', '', '', '', '')",
            [],
        ).unwrap();

        let team = handle_request(
            "GET",
            "/api/matches?team=Galatasaray",
            None,
            &connection,
            "candidate.db",
        );
        assert_eq!(team.status, 200);
        assert!(team.body.contains("\"total\":2"));

        let league = handle_request(
            "GET",
            "/api/matches?league=T\u{00fc}rkiye",
            None,
            &connection,
            "candidate.db",
        );
        assert_eq!(league.status, 200);
        assert!(league.body.contains("\"total\":2"));
    }

    #[test]
    fn match_query_parser_reads_combined_team_filter() {
        let parameters = HashMap::from([("team".to_string(), "Galatasaray".to_string())]);
        let (filter, _, _, _, _) = parse_match_query(&parameters).unwrap();
        assert_eq!(filter.team.as_deref(), Some("Galatasaray"));
    }
    #[test]
    fn ram_engine_filters_odds_and_calculates_summary_in_memory() {
        let connection = source_connection();
        connection
            .execute_batch(
                "CREATE TABLE market_columns (
                    ordinal INTEGER PRIMARY KEY,
                    source_ordinal INTEGER NOT NULL
                );
                CREATE TABLE odds_values (
                    match_id INTEGER NOT NULL,
                    ordinal INTEGER NOT NULL,
                    value REAL NOT NULL
                );
                INSERT INTO market_columns VALUES (0, 13);
                INSERT INTO odds_values VALUES (1, 0, 1.85);",
            )
            .unwrap();

        connection
            .execute(
                "UPDATE match_source_values
             SET c002='Türkiye Süper Lig 2019/2020',
                 c003='Galatasaray',
                 c004='Fenerbahçe'
             WHERE match_id=1",
                [],
            )
            .unwrap();
        let engine = ArsivMotoru::load(&connection).unwrap();
        assert_eq!(engine.row_count, 1);
        assert_eq!(engine.odds_count, 1);
        assert_eq!(engine.benchmark(13, 1.8, 1.9), Some(1));

        let summary = engine.summarize(&[RamNumericFilter {
            ordinal: 13,
            operator: RamOperator::Gte,
            value: 1_800_000,
        }]);
        assert_eq!(summary.matches, 1);
        assert_eq!(summary.leagues, 1);
        assert_eq!(summary.seasons, 1);
        assert_eq!(summary.teams, 2);
        assert_eq!(summary.total_goals, 2);
        assert_eq!(summary.ms1, 1);
        assert_eq!(summary.kg_no, 1);
        assert_eq!(summary.under25, 1);

        let memory = RwLock::new(Some(Arc::new(engine)));
        let response = handle_request_with_memory(
            "GET",
            "/api/source-query?filter_min.13=1.8&filter_max.13=1.9&limit=20",
            None,
            &connection,
            "memory.db",
            Some(&memory),
        );
        assert_eq!(response.status, 200, "{}", response.body);
        assert!(response.body.contains("\"total\":1"));
        assert!(response.body.contains("\"ms1\":1"));
        assert!(response.body.contains("1.85"));
    }
}
