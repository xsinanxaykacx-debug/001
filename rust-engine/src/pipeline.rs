use std::io::{self, BufRead};

use crate::classification::futbol_macimi_mi;
use crate::csv::{for_each_csv_row, for_each_csv_row_with_delimiter};
use crate::header_filter::futbol_baslik_mi;

#[derive(Debug, Default, PartialEq, Eq)]
pub struct CsvStats {
    pub total_rows: usize,
    pub valid_rows: usize,
    pub football_rows: usize,
    pub retained_columns: usize,
}

/// Full-row API for database import and other downstream consumers.
pub fn process_csv_full<R, F>(reader: R, on_match: F) -> io::Result<CsvStats>
where
    R: BufRead,
    F: FnMut(&[String], &[usize], &[String], usize),
{
    process_csv_full_internal(reader, b',', false, on_match)
}

pub fn process_csv_full_with_delimiter<R, F>(
    reader: R,
    delimiter: u8,
    on_match: F,
) -> io::Result<CsvStats>
where
    R: BufRead,
    F: FnMut(&[String], &[usize], &[String], usize),
{
    process_csv_full_internal(reader, delimiter, delimiter == b';', on_match)
}

fn process_csv_full_internal<R, F>(
    reader: R,
    delimiter: u8,
    include_every_valid_row: bool,
    mut on_match: F,
) -> io::Result<CsvStats>
where
    R: BufRead,
    F: FnMut(&[String], &[usize], &[String], usize),
{
    let mut headers: Option<Vec<String>> = None;
    let mut selected_indices: Vec<usize> = Vec::new();
    let mut stats = CsvStats::default();
    let process_row = |row: Vec<String>| {
        if headers.is_none() {
            let normalized_headers: Vec<String> = row
                .iter()
                .enumerate()
                .map(|(index, value)| {
                    let value = value.trim();
                    if index == 0 {
                        value.trim_start_matches('\u{FEFF}').to_string()
                    } else {
                        value.to_string()
                    }
                })
                .collect();
            selected_indices = normalized_headers
                .iter()
                .enumerate()
                .filter_map(|(index, header)| {
                    let key = header.trim().to_lowercase();
                    let metadata = [
                        "tarih",
                        "saat",
                        "lig",
                        "ev sahibi",
                        "deplasman",
                        "1y skor",
                        "2y skor",
                        "ms skor",
                        "1y evgol",
                        "1y depgol",
                        "2y evgol",
                        "2y depgol",
                        "ms evgol",
                        "ms depgol",
                    ];
                    if (include_every_valid_row && !metadata.contains(&key.as_str()))
                        || (!include_every_valid_row && futbol_baslik_mi(header))
                    {
                        Some(index)
                    } else {
                        None
                    }
                })
                .collect();
            stats.retained_columns = selected_indices.len();
            headers = Some(normalized_headers);
            return;
        }
        stats.total_rows += 1;
        let source_row_ordinal = stats.total_rows + 1;
        let source_headers = headers.as_ref().unwrap();
        if row.len() != source_headers.len() {
            return;
        }
        stats.valid_rows += 1;
        if !include_every_valid_row && !futbol_macimi_mi(source_headers, &row) {
            return;
        }
        stats.football_rows += 1;
        on_match(source_headers, &selected_indices, &row, source_row_ordinal);
    };
    if include_every_valid_row {
        for_each_csv_row_with_delimiter(reader, delimiter, process_row)?;
    } else {
        for_each_csv_row(reader, process_row)?;
    }
    Ok(stats)
}

/// Backward-compatible API: returns only retained market columns.
pub fn process_csv<R, F>(reader: R, mut on_match: F) -> io::Result<CsvStats>
where
    R: BufRead,
    F: FnMut(&[String], Vec<String>),
{
    process_csv_full(reader, |headers, indices, row, _source_row_ordinal| {
        let selected_values = indices.iter().map(|&index| row[index].clone()).collect();

        on_match(headers, selected_values);
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn processes_only_football_rows() {
        let csv = concat!(
            "Ma\u{00E7} Sonucu | 1,Tarih\n",
            "1.85,2025-01-01\n",
            ",2025-01-02\n"
        );

        let mut received = Vec::new();

        let stats = process_csv(Cursor::new(csv.as_bytes()), |headers, values| {
            received.push((headers.len(), values));
        })
        .unwrap();

        assert_eq!(stats.total_rows, 2);
        assert_eq!(stats.valid_rows, 2);
        assert_eq!(stats.football_rows, 1);
        assert_eq!(stats.retained_columns, 1);
        assert_eq!(received.len(), 1);
        assert_eq!(received[0].1, vec!["1.85"]);
    }

    #[test]
    fn excludes_metadata_columns() {
        let csv = concat!(
            "Ma\u{00E7} Sonucu | 1,Tarih,Skor\n",
            "1.85,2025-01-01,2-1\n"
        );

        let mut received = Vec::new();

        let stats = process_csv(Cursor::new(csv.as_bytes()), |_, values| {
            received.push(values);
        })
        .unwrap();

        assert_eq!(stats.retained_columns, 1);
        assert_eq!(received[0], vec!["1.85"]);
    }

    #[test]
    fn ignores_rows_with_wrong_column_count() {
        let csv = concat!(
            "Ma\u{00E7} Sonucu | 1,Tarih\n",
            "1.85,2025-01-01\n",
            "1.90\n"
        );

        let mut received = 0;

        let stats = process_csv(Cursor::new(csv.as_bytes()), |_, _| {
            received += 1;
        })
        .unwrap();

        assert_eq!(stats.total_rows, 2);
        assert_eq!(stats.valid_rows, 1);
        assert_eq!(stats.football_rows, 1);
        assert_eq!(received, 1);
    }

    #[test]
    fn full_api_exposes_metadata_and_market_indices() {
        let csv = concat!(
            "Tarih,Ev Sahibi,Ma\u{00E7} Sonucu | 1\n",
            "2025-01-01,Test FC,1.85\n"
        );

        let mut captured = false;
        let mut captured_ordinal = 0;

        let stats = process_csv_full(
            Cursor::new(csv.as_bytes()),
            |headers, indices, row, source_row_ordinal| {
                captured = true;
                captured_ordinal = source_row_ordinal;
                assert_eq!(headers[0], "Tarih");
                assert_eq!(row[1], "Test FC");
                assert_eq!(indices.len(), 1);
                assert_eq!(row[indices[0]], "1.85");
            },
        )
        .unwrap();

        assert!(captured);
        assert_eq!(captured_ordinal, 2);
        assert_eq!(stats.football_rows, 1);
        assert_eq!(stats.retained_columns, 1);
    }
}
