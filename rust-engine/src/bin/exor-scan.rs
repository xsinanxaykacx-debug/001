use exor_engine::pipeline::process_csv;
use std::fs::File;
use std::io::{BufReader, Error, ErrorKind};
use std::time::Instant;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let path = std::env::args_os()
        .nth(1)
        .ok_or_else(|| Error::new(ErrorKind::InvalidInput, "CSV dosya yolu gerekli"))?;

    let file = File::open(&path)?;
    let size = file.metadata()?.len();
    let reader = BufReader::with_capacity(1024 * 1024, file);

    println!("EXOR Rust CSV taramasi basliyor...");
    println!("Dosya boyutu: {:.2} MB", size as f64 / 1_048_576.0);

    let start = Instant::now();

    let stats = process_csv(reader, |_, _| {})?;

    let elapsed = start.elapsed();

    println!("\n--- SONUC ---");
    println!("Toplam satir:       {}", stats.total_rows);
    println!("Gecerli satir:      {}", stats.valid_rows);
    println!("Futbol maci:        {}", stats.football_rows);
    println!("Secilen sutun:      {}", stats.retained_columns);
    println!(
        "Gecersiz satir:     {}",
        stats.total_rows - stats.valid_rows
    );
    println!("Sure:               {:.2} saniye", elapsed.as_secs_f64());

    if elapsed.as_secs_f64() > 0.0 {
        println!(
            "Okuma hizi:         {:.2} MB/s",
            size as f64 / 1_048_576.0 / elapsed.as_secs_f64()
        );
    }

    Ok(())
}
