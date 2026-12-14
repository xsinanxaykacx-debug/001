use rusqlite::Connection;
use std::error::Error;

fn main() -> Result<(), Box<dyn Error>> {
    let path = "..\\dist\\exor.db";
    let conn = Connection::open(path)?;

    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;

    let matches: i64 = conn.query_row("SELECT COUNT(*) FROM matches", [], |row| row.get(0))?;

    let markets: i64 =
        conn.query_row("SELECT COUNT(*) FROM market_columns", [], |row| row.get(0))?;

    let odds: i64 = conn.query_row("SELECT COUNT(*) FROM match_odds", [], |row| row.get(0))?;

    println!("SQLite integrity: {integrity}");
    println!("Matches: {matches}");
    println!("Market columns: {markets}");
    println!("Odds records: {odds}");

    Ok(())
}
