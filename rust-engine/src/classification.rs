const FUTBOL_TANIMA_SUTUNLARI: [&str; 8] = [
    "Ma\u{00E7} Sonucu | 1",
    "Kar\u{015F}\u{0131}l\u{0131}kl\u{0131} Gol | Var",
    "Toplam Gol Aral\u{0131}\u{011F}\u{0131} | 0-1 Gol",
    "\u{0130}lk Gol | 1",
    "1. Yar\u{0131} Sonucu | 1",
    "Ma\u{00E7} Sonucu ve (2,5) Alt/\u{00DC}st | 1 ve Alt",
    "(7,5) Korner Alt/\u{00DC}st | Alt",
    "(1,5) Kart Alt/\u{00DC}st | Alt",
];

pub fn futbol_macimi_mi(headers: &[String], row: &[String]) -> bool {
    FUTBOL_TANIMA_SUTUNLARI.iter().any(|target| {
        headers
            .iter()
            .rposition(|header| header == target)
            .and_then(|index| row.get(index))
            .is_some_and(|value| !value.trim().is_empty())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers() -> Vec<String> {
        FUTBOL_TANIMA_SUTUNLARI
            .iter()
            .map(|s| s.to_string())
            .collect()
    }

    #[test]
    fn recognizes_actual_csv_headers() {
        let actual = [
            "Ma\u{00E7} Sonucu | 1",
            "Kar\u{015F}\u{0131}l\u{0131}kl\u{0131} Gol | Var",
            "Toplam Gol Aral\u{0131}\u{011F}\u{0131} | 0-1 Gol",
            "\u{0130}lk Gol | 1",
            "1. Yar\u{0131} Sonucu | 1",
            "Ma\u{00E7} Sonucu ve (2,5) Alt/\u{00DC}st | 1 ve Alt",
            "(7,5) Korner Alt/\u{00DC}st | Alt",
            "(1,5) Kart Alt/\u{00DC}st | Alt",
        ];

        for (expected, actual) in FUTBOL_TANIMA_SUTUNLARI.iter().zip(actual.iter()) {
            assert_eq!(expected, actual);
        }
    }

    #[test]
    fn empty_recognition_columns_are_not_football() {
        assert!(!futbol_macimi_mi(&headers(), &vec![String::new(); 8]));
    }

    #[test]
    fn any_one_recognition_column_is_sufficient() {
        let headers = headers();

        for index in 0..8 {
            let mut row = vec![String::new(); 8];
            row[index] = "1.85".to_string();
            assert!(futbol_macimi_mi(&headers, &row));
        }
    }

    #[test]
    fn whitespace_only_values_are_not_football() {
        assert!(!futbol_macimi_mi(&headers(), &vec!["   ".to_string(); 8]));
    }

    #[test]
    fn duplicate_headers_use_the_last_column() {
        let headers = vec![
            FUTBOL_TANIMA_SUTUNLARI[0].to_string(),
            FUTBOL_TANIMA_SUTUNLARI[0].to_string(),
        ];
        let row = vec!["1.85".to_string(), String::new()];
        assert!(!futbol_macimi_mi(&headers, &row));
    }
}
