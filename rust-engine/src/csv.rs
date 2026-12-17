use std::io::{self, BufRead};

fn take_field(field: &mut Vec<u8>) -> io::Result<String> {
    String::from_utf8(std::mem::take(field))
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))
}

/// CSV satırlarını akış hâlinde işler; tırnaklı virgül ve çok satırlı alanları destekler.
pub fn for_each_csv_row<R, F>(reader: R, on_row: F) -> io::Result<()>
where
    R: BufRead,
    F: FnMut(Vec<String>),
{
    for_each_csv_row_with_delimiter(reader, b',', on_row)
}

pub fn for_each_csv_row_with_delimiter<R, F>(
    mut reader: R,
    delimiter: u8,
    mut on_row: F,
) -> io::Result<()>
where
    R: BufRead,
    F: FnMut(Vec<String>),
{
    let mut physical_line = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut field: Vec<u8> = Vec::new();
    let mut in_quotes = false;
    let mut after_quote = false;

    loop {
        physical_line.clear();
        let bytes_read = reader.read_until(b'\n', &mut physical_line)?;
        if bytes_read == 0 {
            break;
        }

        let mut i = 0;
        while i < physical_line.len() {
            let byte = physical_line[i];

            if in_quotes {
                if byte == b'"' {
                    if physical_line.get(i + 1) == Some(&b'"') {
                        field.push(b'"');
                        i += 2;
                        continue;
                    }
                    in_quotes = false;
                    after_quote = true;
                } else {
                    field.push(byte);
                }
                i += 1;
                continue;
            }

            if after_quote {
                match byte {
                    value if value == delimiter => {
                        row.push(take_field(&mut field)?);
                        after_quote = false;
                    }
                    b'\n' => {
                        row.push(take_field(&mut field)?);
                        after_quote = false;
                        on_row(std::mem::take(&mut row));
                    }
                    b'\r' => {}
                    _ => {
                        return Err(io::Error::new(
                            io::ErrorKind::InvalidData,
                            "Kapanan CSV tırnağından sonra ayraç veya satır sonu bekleniyordu.",
                        ))
                    }
                }
                i += 1;
                continue;
            }

            match byte {
                b'"' if field.is_empty() => in_quotes = true,
                b'"' => {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidData,
                        "Tırnak, tırnaklı alanın dışında kullanılmış.",
                    ))
                }
                value if value == delimiter => row.push(take_field(&mut field)?),
                b'\n' => {
                    row.push(take_field(&mut field)?);
                    on_row(std::mem::take(&mut row));
                }
                b'\r' => {}
                _ => field.push(byte),
            }
            i += 1;
        }
    }

    if in_quotes {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "CSV dosyası kapanmamış tırnaklı alan içeriyor.",
        ));
    }

    if after_quote || !field.is_empty() || !row.is_empty() {
        row.push(take_field(&mut field)?);
        on_row(row);
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn parse(input: &str) -> Vec<Vec<String>> {
        let mut rows = Vec::new();
        for_each_csv_row(Cursor::new(input.as_bytes()), |row| rows.push(row)).unwrap();
        rows
    }

    #[test]
    fn parses_basic_csv() {
        let rows = parse("Tarih,Lig,Skor\n2025-01-01,Test,2-1\n");
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[1], vec!["2025-01-01", "Test", "2-1"]);
    }

    #[test]
    fn supports_commas_inside_quotes() {
        let rows = parse("Ev,Deplasman\n\"A, B\",C\n");
        assert_eq!(rows[1][0], "A, B");
    }

    #[test]
    fn supports_escaped_quotes() {
        let rows = parse("Ad\n\"FC \"\"Test\"\"\"\n");
        assert_eq!(rows[1][0], "FC \"Test\"");
    }

    #[test]
    fn supports_multiline_fields() {
        let rows = parse("A,B\n\"satır 1\nsatır 2\",X\n");
        assert_eq!(rows[1][0], "satır 1\nsatır 2");
        assert_eq!(rows[1][1], "X");
    }

    #[test]
    fn preserves_crlf_inside_quoted_fields() {
        let rows = parse("A,B\r\n\"satır 1\r\nsatır 2\",X\r\n");
        assert_eq!(rows[1][0], "satır 1\r\nsatır 2");
        assert_eq!(rows[1][1], "X");
    }

    #[test]
    fn supports_crlf() {
        let rows = parse("A,B\r\n1,2\r\n");
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[1], vec!["1", "2"]);
    }

    #[test]
    fn supports_turkish_utf8() {
        let rows = parse("Ev Sahibi,Deplasman\nİstanbul,İzmir\n");
        assert_eq!(rows[1][0], "İstanbul");
        assert_eq!(rows[1][1], "İzmir");
    }

    #[test]
    fn supports_empty_trailing_field() {
        let rows = parse("A,B,C\n1,2,\n");
        assert_eq!(rows[1], vec!["1", "2", ""]);
    }

    #[test]
    fn supports_empty_quoted_field_at_eof_without_newline() {
        let rows = parse("\"\"");
        assert_eq!(rows, vec![vec![""]]);
    }

    #[test]
    fn rejects_unterminated_quoted_field() {
        let result = for_each_csv_row(Cursor::new(b"Ad\n\"kapanmadi"), |_| {});
        assert_eq!(result.unwrap_err().kind(), io::ErrorKind::InvalidData);
    }

    #[test]
    fn rejects_quote_inside_unquoted_field() {
        let result = for_each_csv_row(Cursor::new(b"Ad\nFC \"Test\"\n"), |_| {});
        assert_eq!(result.unwrap_err().kind(), io::ErrorKind::InvalidData);
    }

    #[test]
    fn rejects_characters_after_closing_quote() {
        let result = for_each_csv_row(Cursor::new(b"Ad\n\"Test\"x\n"), |_| {});
        assert_eq!(result.unwrap_err().kind(), io::ErrorKind::InvalidData);
    }

    #[test]
    fn rejects_invalid_utf8_in_field() {
        let result = for_each_csv_row(Cursor::new(vec![0xff]), |_| {});
        assert_eq!(result.unwrap_err().kind(), io::ErrorKind::InvalidData);
    }
}
