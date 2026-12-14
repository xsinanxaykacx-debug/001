use rusqlite::{Connection, OpenFlags};
use std::error::Error;

fn main() -> Result<(), Box<dyn Error>> {
    let path = "..\\dist\\exor.db";

    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;

    println!("========== TABLOLAR VE INDEKSLER ==========");

    {
        let mut stmt = conn.prepare(
            "SELECT type, name, tbl_name, sql
             FROM sqlite_master
             WHERE type IN ('table', 'index')
             ORDER BY type, tbl_name, name",
        )?;

        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })?;

        for row in rows {
            let (kind, name, table, sql) = row?;
            println!("\n[{kind}] {name} -> {table}");
            if let Some(sql) = sql {
                println!("{sql}");
            }
        }
    }

    for table in ["matches", "market_columns", "match_odds"] {
        println!("\n========== {table} SUTUNLARI ==========");

        let sql = format!("PRAGMA table_info('{table}')");
        let mut stmt = conn.prepare(&sql)?;

        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, i64>(5)?,
            ))
        })?;

        for row in rows {
            let (cid, name, data_type, not_null, default, pk) = row?;
            println!(
                "{cid:>3} | {name:<28} | {data_type:<10} | NOT NULL={not_null} | PK={pk} | DEFAULT={default:?}"
            );
        }
    }

    println!("\n========== SQLITE SURUMU ==========");
    let version: String = conn.query_row("SELECT sqlite_version()", [], |row| row.get(0))?;
    println!("{version}");

    Ok(())
}
