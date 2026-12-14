use exor_engine::csv::for_each_csv_row;
use std::fs::File;
use std::io::BufReader;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let file = File::open(r"..\dist\birlesik.csv")?;
    let mut first = true;

    for_each_csv_row(BufReader::new(file), |row| {
        if !first {
            return;
        }
        first = false;

        println!("TOPLAM BASLIK: {}", row.len());

        for (i, header) in row.iter().enumerate() {
            let lower = header.to_lowercase();

            if i < 15
                || lower.contains("sonucu")
                || lower.contains("gol")
                || lower.contains("korner")
                || lower.contains("kart")
                || lower.contains("ilk")
            {
                println!("{:03}: {:?}", i, header);
            }
        }
    })?;

    Ok(())
}
