use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn main() -> Result<(), Box<dyn Error>> {
    let conn = Connection::open_with_flags(
        r"..\dist\exor-normalized-candidate.db",
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;

    println!("========== 256 ORDINAL DENETIMI ==========");

    let mut empty = Vec::new();
    let mut populated = 0;

    for ordinal in 0..256i64 {
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM odds_values WHERE ordinal = ?1",
            [ordinal],
            |r| r.get(0),
        )?;

        if count == 0 {
            empty.push(ordinal);
            println!("Ordinal {:03}: BOS", ordinal);
        } else {
            populated += 1;
        }
    }

    println!("\nDolu ordinal: {}", populated);
    println!("Bos ordinal: {}", empty.len());
    println!("Bos liste: {:?}", empty);

    Ok(())
}
