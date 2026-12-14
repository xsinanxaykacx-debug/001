use exor_engine::sqlite::{import_csv, normalize_odds_values};
use rusqlite::Connection;
use std::error::Error;
use std::io::{Cursor, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

struct DatabaseCleanup(PathBuf);

impl Drop for DatabaseCleanup {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
        for suffix in ["-wal", "-shm"] {
            let mut sidecar = self.0.as_os_str().to_os_string();
            sidecar.push(suffix);
            let _ = std::fs::remove_file(PathBuf::from(sidecar));
        }
    }
}

struct ServerProcess(Child);

impl Drop for ServerProcess {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn request(address: &str, path: &str) -> Result<String, Box<dyn Error>> {
    let mut stream = TcpStream::connect(address)?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    write!(
        stream,
        "GET {path} HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n"
    )?;

    let mut response = String::new();
    stream.read_to_string(&mut response)?;
    Ok(response)
}

#[test]
fn csv_import_normalization_and_http_api_work_end_to_end() -> Result<(), Box<dyn Error>> {
    let nonce = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
    let database_path =
        std::env::temp_dir().join(format!("exor-server-e2e-{}-{nonce}.db", std::process::id()));
    let _database_cleanup = DatabaseCleanup(database_path.clone());

    let mut headers = [
        "Tarih", "Saat", "Lig/Sezon", "Ev Sahibi", "Deplasman", "Maç",
        "İY Skor", "Skor", "Maç Durumu", "Maç ID", "İddaa Kodu",
        "Kaynak URL", "Arşiv Sayfa Durumu", "Maç Sonucu | 1",
    ].into_iter().map(str::to_string).collect::<Vec<_>>();
    let mut values = [
        "2025-01-01", "12:00", "Lig A", "Ev A", "Dep A", "Ev A - Dep A",
        "1-0", "2-0", "FT", "ext-1", "code-1", "https://source/1",
        "complete", "1.85",
    ].into_iter().map(str::to_string).collect::<Vec<_>>();
    for ordinal in 14..394 {
        headers.push(format!("Metadata {ordinal:03}"));
        values.push(if ordinal == 393 { "tail-value".to_string() } else { String::new() });
    }
    let csv = format!("{}\\n{}\\n", headers.join(","), values.join(","));

    let imported = import_csv(Cursor::new(csv.as_bytes()), &database_path, 1)?;
    assert_eq!(imported.imported_matches, 1);

    let mut connection = Connection::open(&database_path)?;
    let normalized = normalize_odds_values(&mut connection)?;
    assert_eq!(normalized.processed_matches, 1);
    assert_eq!(normalized.inserted_odds, 1);
    drop(connection);

    let probe = TcpListener::bind("127.0.0.1:0")?;
    let port = probe.local_addr()?.port();
    drop(probe);

    let address = format!("127.0.0.1:{port}");
    let child = Command::new(env!("CARGO_BIN_EXE_exor-server"))
        .arg(&database_path)
        .arg(&address)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    let _server = ServerProcess(child);

    let mut ready = false;
    for _ in 0..40 {
        if TcpStream::connect(&address).is_ok() {
            ready = true;
            break;
        }
        thread::sleep(Duration::from_millis(50));
    }
    if !ready {
        return Err("EXOR Rust API did not start before the timeout.".into());
    }

    let metadata = request(&address, "/api/archive/meta")?;
    assert!(metadata.starts_with("HTTP/1.1 200 OK"));
    assert!(metadata.contains("\"matches\":1"));
    assert!(metadata.contains("\"normalized_odds\":1"));

    let matches = request(
        &address,
        "/api/matches?date_from=2025-01-01&odds_ordinal=0&odds_min=1.5",
    )?;
    assert!(matches.starts_with("HTTP/1.1 200 OK"));
    assert!(matches.contains("\"home_team\":\"Ev A\""));
    assert!(matches.contains("\"match_name\":\"Ev A - Dep A\""));
    assert!(matches.contains("\"matched_odds\":1.85"));

    let source_columns = request(&address, "/api/source-columns")?;
    assert!(source_columns.starts_with("HTTP/1.1 200 OK"));
    assert!(source_columns.contains(r#""ordinal":3,"name":"Ev Sahibi""#));
    assert!(source_columns.contains(r#""ordinal":393,"name":"Metadata 393""#));

    let source_query = request(
        &address,
        "/api/source-query?filter.3=Ev%20A&filter.393=tail-value&filter_min.0=2025-01-01&filter_max.0=2025-01-01&filter_min.13=1.8&filter_max.13=1.9&team=Ev%20A&sort_ordinal=3&direction=asc&limit=10",
    )?;
    assert!(source_query.starts_with("HTTP/1.1 200 OK"));
    assert!(source_query.contains(r#""total":1"#));
    assert!(source_query.contains(r#""name":"Ev Sahibi""#));
    assert!(source_query.contains(r#""values":["2025-01-01","12:00","Lig A","Ev A""#));
    assert!(source_query.contains("tail-value"));

    let matches_with_odds = request(&address, "/api/matches?include_odds=1&limit=10")?;
    assert!(matches_with_odds.starts_with("HTTP/1.1 200 OK"));
    assert!(matches_with_odds
        .contains(r#""odds":[{"ordinal":0,"market":"Maç Sonucu | 1","value":1.85}]"#));

    let odds = request(&address, "/api/matches/1/odds")?;
    assert!(odds.starts_with("HTTP/1.1 200 OK"));
    assert!(odds.contains("\"market\":\"Maç Sonucu | 1\""));
    assert!(odds.contains("\"value\":1.85"));

    Ok(())
}
