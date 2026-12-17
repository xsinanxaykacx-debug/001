use std::error::Error;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::time::Instant;

use exor_engine::sqlite::{
    import_csv_with_normalized_odds, import_csv_with_semicolon_normalized_odds,
};

fn detect_delimiter(reader: &mut BufReader<File>) -> Result<u8, Box<dyn Error>> {
    let (commas, semicolons) = {
        let buffer = reader.fill_buf()?;
        let end = buffer
            .iter()
            .position(|byte| *byte == b'\n')
            .unwrap_or(buffer.len());
        let record = &buffer[..end];
        let mut commas = 0usize;
        let mut semicolons = 0usize;
        let mut quoted = false;
        let mut index = 0usize;
        while index < record.len() {
            match record[index] {
                b'"' if quoted && record.get(index + 1) == Some(&b'"') => index += 1,
                b'"' => quoted = !quoted,
                b',' if !quoted => commas += 1,
                b';' if !quoted => semicolons += 1,
                _ => {}
            }
            index += 1;
        }
        (commas, semicolons)
    };
    if commas == 0 && semicolons == 0 {
        return Err("CSV başlığında virgül veya noktalı virgül ayıracı bulunamadı.".into());
    }
    Ok(if semicolons > commas { b';' } else { b',' })
}

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<String> = std::env::args().collect();

    // Resolve defaults from the Cargo project, not the caller's working directory.
    let mut project_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    project_root.pop();

    let csv_path = args.get(1).map(PathBuf::from).unwrap_or_else(|| {
        let root_csv = project_root.join("data.csv");
        if root_csv.is_file() {
            root_csv
        } else {
            project_root.join("dist").join("data.csv")
        }
    });

    // Never default to the application's live database.
    let db_path = args
        .get(2)
        .map(PathBuf::from)
        .unwrap_or_else(|| project_root.join("dist").join("exor-data-254.db"));

    let batch_size = 500usize;

    if !csv_path.exists() {
        return Err(format!("CSV not found: {}", csv_path.display()).into());
    }

    println!("EXOR SQLite import starting...");
    println!("CSV: {}", csv_path.display());
    println!("DB: {}", db_path.display());
    println!("Batch size: {}", batch_size);

    let file_size = std::fs::metadata(&csv_path)?.len();
    println!("CSV size: {:.2} MB", file_size as f64 / 1_048_576.0);

    let start = Instant::now();
    let file = File::open(&csv_path)?;
    let mut reader = BufReader::with_capacity(1024 * 1024, file);
    let delimiter = detect_delimiter(&mut reader)?;
    println!("CSV delimiter: {}", delimiter as char);
    let source_filename = csv_path.file_name().and_then(|name| name.to_str());
    let stats = if delimiter == b';' {
        import_csv_with_semicolon_normalized_odds(reader, &db_path, batch_size, source_filename)?
    } else {
        import_csv_with_normalized_odds(reader, &db_path, batch_size, source_filename)?
    };

    let elapsed = start.elapsed();
    let db_size = std::fs::metadata(&db_path)?.len();

    println!("\n--- IMPORT RESULT ---");
    println!("Total CSV rows: {}", stats.csv.total_rows);
    println!("Valid CSV rows: {}", stats.csv.valid_rows);
    println!("Imported source rows: {}", stats.csv.football_rows);
    println!("Imported matches: {}", stats.imported_matches);
    println!("Retained market columns: {}", stats.csv.retained_columns);
    println!(
        "Normalized market columns: {}",
        stats.normalized_odds.normalized_market_columns
    );
    println!(
        "Normalized odds records: {}",
        stats.normalized_odds.inserted_odds
    );
    println!("Database size: {:.2} MB", db_size as f64 / 1_048_576.0);
    println!("Elapsed: {:.2} seconds", elapsed.as_secs_f64());
    println!("Database: {}", stats.database_path);

    Ok(())
}
