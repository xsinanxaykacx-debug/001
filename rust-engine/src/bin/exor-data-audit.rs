use exor_engine::pipeline::process_csv_full_with_delimiter;
use rusqlite::{Connection, OpenFlags};
use std::error::Error;
use std::fs::File;
use std::io::{BufReader, Read};
use std::path::PathBuf;

fn scalar_i64(connection: &Connection, sql: &str) -> rusqlite::Result<i64> {
    connection.query_row(sql, [], |row| row.get(0))
}

fn parse_odds(raw: Option<String>) -> Option<f64> {
    let value = raw?;
    let value = value.trim();
    if value.is_empty() || value == "-" {
        return None;
    }
    let normalized = value.replace(',', ".");
    if normalized.matches('.').count() > 1
        || !normalized.chars().all(|c| c.is_ascii_digit() || c == '.')
    {
        return None;
    }
    let number = normalized.parse::<f64>().ok()?;
    (number.is_finite() && number > 0.0).then_some(number)
}

fn fingerprint_file(path: &std::path::Path) -> Result<(u64, u64), Box<dyn Error>> {
    let file = File::open(path)?;
    let mut reader = BufReader::with_capacity(1024 * 1024, file);
    let mut buffer = vec![0u8; 1024 * 1024];
    let mut hash = 0xcbf29ce484222325u64;
    let mut bytes = 0u64;
    loop {
        let count = reader.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        for byte in &buffer[..count] {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x100000001b3);
        }
        bytes += count as u64;
    }
    Ok((hash, bytes))
}

fn audit_all_source_cells(
    connection: &Connection,
    csv_path: &std::path::Path,
    source_column_count: usize,
    source_headers: &[String],
) -> Result<(u64, u64), Box<dyn Error>> {
    let select_columns = (0..source_column_count)
        .map(|i| format!("source.c{i:03}"))
        .collect::<Vec<_>>()
        .join(", ");
    let sql = format!(
        "SELECT matches.source_row_ordinal, {select_columns}
         FROM matches
         JOIN match_source_values AS source ON source.match_id = matches.id
         ORDER BY matches.source_row_ordinal"
    );
    let mut statement = connection.prepare(&sql)?;
    let mut database_rows = statement.query([])?;
    let mut mismatch: Option<String> = None;
    let mut header_checked = false;
    let mut checked_rows = 0u64;
    let mut checked_cells = 0u64;

    let file = File::open(csv_path)?;
    let stats = process_csv_full_with_delimiter(
        BufReader::with_capacity(1024 * 1024, file),
        b';',
        |headers, _market_indices, source_row, source_ordinal| {
            if mismatch.is_some() {
                return;
            }
            if !header_checked {
                if headers != source_headers {
                    mismatch = Some(
                        "CSV başlıkları SQLite source_columns ile bire bir aynı değil.".to_string(),
                    );
                    return;
                }
                header_checked = true;
            }
            let database_row = match database_rows.next() {
                Ok(Some(row)) => row,
                Ok(None) => {
                    mismatch = Some(format!(
                        "CSV'de fazla maç satırı var: kaynak satır {source_ordinal}"
                    ));
                    return;
                }
                Err(error) => {
                    mismatch = Some(format!("SQLite satırı okunamadı: {error}"));
                    return;
                }
            };
            let database_ordinal = match database_row.get::<_, i64>(0) {
                Ok(value) => value,
                Err(error) => {
                    mismatch = Some(format!("Kaynak satır numarası okunamadı: {error}"));
                    return;
                }
            };
            if database_ordinal != source_ordinal as i64 {
                mismatch = Some(format!(
                    "Satır sırası uyuşmuyor: CSV={source_ordinal}, SQLite={database_ordinal}"
                ));
                return;
            }

            for column in 0..headers.len() {
                let actual = match database_row.get::<_, String>(column + 1) {
                    Ok(value) => value,
                    Err(error) => {
                        mismatch = Some(format!(
                            "SQLite hücresi okunamadı: satır {source_ordinal}, sütun {}: {error}",
                            column + 1
                        ));
                        return;
                    }
                };
                let expected = source_row[column].replace("\r\n", "\n").replace('\r', "\n");
                if actual != expected {
                    mismatch = Some(format!(
                        "Hücre farkı: kaynak satır {source_ordinal}, sütun {} ('{}'), CSV={:?}, SQLite={:?}",
                        column + 1,
                        headers[column],
                        expected,
                        actual
                    ));
                    return;
                }
                checked_cells += 1;
            }
            checked_rows += 1;
        },
    )?;

    if let Some(error) = mismatch {
        return Err(error.into());
    }
    if checked_rows != stats.football_rows as u64 {
        return Err(format!(
            "Satır sayısı uyuşmuyor: doğrulanan={checked_rows}, CSV geçerli={}",
            stats.football_rows
        )
        .into());
    }
    if database_rows.next()?.is_some() {
        return Err("SQLite içinde CSV'de bulunmayan fazla maç satırı var.".into());
    }
    Ok((checked_rows, checked_cells))
}

fn audit_normalized_odds(
    connection: &Connection,
    source_market_columns: &[(i64, i64, String)],
) -> Result<(u64, u64), Box<dyn Error>> {
    let mut expected_values = 0u64;
    let mut matched_values = 0u64;

    for (ordinal, source_ordinal, name) in source_market_columns {
        let column = format!("c{source_ordinal:03}");
        let sql = format!(
            "SELECT source.{column}, normalized.value
             FROM matches
             JOIN match_source_values AS source ON source.match_id = matches.id
             LEFT JOIN odds_values AS normalized
               ON normalized.match_id = matches.id AND normalized.ordinal = {ordinal}
             ORDER BY matches.id"
        );
        let mut statement = connection.prepare(&sql)?;
        let mut rows = statement.query([])?;
        while let Some(row) = rows.next()? {
            let raw: Option<String> = Some(row.get(0)?);
            let actual: Option<f64> = row.get(1)?;
            let expected = parse_odds(raw);
            match (expected, actual) {
                (Some(expected), Some(actual))
                    if actual.is_finite()
                        && (expected - actual).abs() <= expected.abs().max(1.0) * 1e-12 =>
                {
                    expected_values += 1;
                    matched_values += 1;
                }
                (Some(expected), actual) => {
                    return Err(format!(
                        "Oran uyuşmazlığı: ordinal={ordinal}, başlık='{name}', beklenen={expected}, bulunan={actual:?}"
                    ).into());
                }
                (None, Some(actual)) => {
                    return Err(format!(
                        "Kaynakta geçersiz/boş oran olmasına rağmen normalize kayıt var: ordinal={ordinal}, başlık='{name}', değer={actual}"
                    ).into());
                }
                (None, None) => {}
            }
        }
        println!(
            "Oran denetimi: {}/{} - {}",
            ordinal + 1,
            source_market_columns.len(),
            name
        );
    }
    Ok((expected_values, matched_values))
}

fn main() -> Result<(), Box<dyn Error>> {
    let mut args = std::env::args_os().skip(1);
    let database_path = args
        .next()
        .map(PathBuf::from)
        .ok_or("Kullanım: exor-data-audit <db-yolu> <DATA.csv-yolu>")?;
    let csv_path = args
        .next()
        .map(PathBuf::from)
        .ok_or("Kullanım: exor-data-audit <db-yolu> <DATA.csv-yolu>")?;
    if !csv_path.is_file() {
        return Err(format!("CSV bulunamadı: {}", csv_path.display()).into());
    }
    if !database_path.is_file() {
        return Err(format!("SQLite veritabanı bulunamadı: {}", database_path.display()).into());
    }

    println!("EXOR DATA.CSV TAM EŞDEĞERLİK DENETİMİ");
    println!("CSV: {}", csv_path.display());
    println!("DB:  {}", database_path.display());

    let connection = Connection::open_with_flags(&database_path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    // The database contains indexes built with the application's EXOR_TR_V2
    // Turkish collation. The audit binary intentionally does not implement or
    // substitute that comparator; doing so would make SQLite's index-order
    // integrity check report false corruption. Verify that the database schema
    // is readable here, then audit every imported source cell and odds value
    // directly below. Full index integrity must be checked by the application
    // connection with its canonical EXOR_TR_V2 implementation.
    let schema_version: i64 =
        connection.query_row("PRAGMA schema_version", [], |row| row.get(0))?;
    if schema_version <= 0 {
        return Err("SQLite şema sürümü okunamadı.".into());
    }

    let source_column_count =
        scalar_i64(&connection, "SELECT COUNT(*) FROM source_columns")? as usize;
    let matches = scalar_i64(&connection, "SELECT COUNT(*) FROM matches")?;
    let source_rows = scalar_i64(&connection, "SELECT COUNT(*) FROM match_source_values")?;
    let odds_rows = scalar_i64(&connection, "SELECT COUNT(*) FROM match_odds")?;
    let market_count = scalar_i64(&connection, "SELECT COUNT(*) FROM market_columns")?;

    let source_headers = {
        let mut statement =
            connection.prepare("SELECT name FROM source_columns ORDER BY source_ordinal")?;
        let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };
    if source_column_count != 254 || source_headers.len() != 254 {
        return Err(format!(
            "Kaynak sütun sayısı 254 değil: source_columns={source_column_count}, headers={}",
            source_headers.len()
        )
        .into());
    }

    let market_columns = {
        let mut statement = connection
            .prepare("SELECT ordinal, source_ordinal, name FROM market_columns ORDER BY ordinal")?;
        let rows = statement.query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, i64>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };
    if market_count != 240 || market_columns.len() != 240 {
        return Err(format!("Pazar sütunu sayısı 240 değil: {market_count}").into());
    }
    for (expected_ordinal, (ordinal, source_ordinal, name)) in market_columns.iter().enumerate() {
        if *ordinal != expected_ordinal as i64
            || *source_ordinal < 0
            || *source_ordinal as usize >= source_headers.len()
            || source_headers[*source_ordinal as usize] != *name
        {
            return Err(format!(
                "Pazar başlık eşlemesi bozuk: ordinal={ordinal}, source_ordinal={source_ordinal}, name='{name}'"
            ).into());
        }
    }

    let (source_hash, source_bytes) = fingerprint_file(&csv_path)?;
    let metadata = {
        let mut statement = connection.prepare("SELECT key, value FROM engine_metadata")?;
        let rows = statement.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        })?;
        rows.collect::<rusqlite::Result<std::collections::HashMap<_, _>>>()?
    };
    let get = |key: &str| metadata.get(key).map(String::as_str).unwrap_or("");
    let db_hash = get("source_fingerprint");
    let db_bytes = get("source_size_bytes");
    if db_hash != format!("{source_hash:016x}") || db_bytes != source_bytes.to_string() {
        return Err(format!(
            "Kaynak dosya parmak izi uyuşmuyor: CSV={source_hash:016x}/{source_bytes}, DB={db_hash}/{db_bytes}"
        ).into());
    }

    println!("SQLite şeması: PASS (özel sıralama indeksleri bu araçta denetlenmiyor)");
    println!("Kaynak sütunları: {source_column_count}");
    println!("Maç: {matches}");
    println!("Ham kaynak satırları: {source_rows}");
    println!("Ham oran satırları: {odds_rows}");
    println!("Pazar sütunları: {market_count}");
    println!("Kaynak boyutu: {source_bytes} bytes");
    println!("Kaynak FNV-1a: {source_hash:016x}");
    println!("Başlık eşleşmesi: PASS (254/254)");

    if source_rows != matches || odds_rows != matches {
        return Err("matches / match_source_values / match_odds satır sayıları uyuşmuyor.".into());
    }

    let (verified_rows, verified_cells) =
        audit_all_source_cells(&connection, &csv_path, source_column_count, &source_headers)?;
    println!("Hücre bazında kaynak eşdeğerliği: PASS");
    println!("Doğrulanan maç: {verified_rows}");
    println!("Doğrulanan hücre: {verified_cells}");

    let (expected_odds, matched_odds) = audit_normalized_odds(&connection, &market_columns)?;
    println!("Normalize oran sayısı: {expected_odds}");
    println!("Eşleşen normalize oran: {matched_odds}");
    if expected_odds != matched_odds {
        return Err("Normalize oran eşdeğerliği başarısız.".into());
    }
    let normalized_odds_count = scalar_i64(&connection, "SELECT COUNT(*) FROM odds_values")? as u64;
    if normalized_odds_count != matched_odds {
        return Err(format!(
            "Normalize oran tablosunda fazla/eksik kayıt var: tablo={normalized_odds_count}, kaynakta beklenen={matched_odds}"
        ).into());
    }

    println!("SONUÇ: DATA.CSV TAM EŞDEĞERLİK DENETİMİ BAŞARILI");
    Ok(())
}
