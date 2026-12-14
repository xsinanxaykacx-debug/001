pub mod classification;
pub mod csv;
pub mod header_filter;
pub mod pipeline;
pub mod query;
pub mod sqlite;

pub fn tr_lower(input: &str) -> String {
    let mut out = String::new();

    for ch in input.chars() {
        match ch {
            'I' => out.push('\u{0131}'),
            '\u{0130}' => out.push('i'),
            _ => out.extend(ch.to_lowercase()),
        }
    }

    out
}

pub fn parse_score(input: &str) -> Option<(u32, u32)> {
    let parts: Vec<&str> = input
        .trim()
        .split(['-', '\u{2013}', '\u{2014}', ':'])
        .collect();

    if parts.len() != 2 {
        return None;
    }

    Some((parts[0].trim().parse().ok()?, parts[1].trim().parse().ok()?))
}

pub fn score_normalize(input: &str) -> String {
    if let Some((home, away)) = parse_score(input) {
        return format!("{}-{}", home, away);
    }

    tr_lower(input)
        .chars()
        .filter(|c| !c.is_whitespace())
        .collect()
}

pub fn contains_tr(haystack: &str, needle: &str) -> bool {
    tr_lower(haystack).contains(&tr_lower(needle))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turkish_lowercase_matches_browser_locale_rules() {
        assert_eq!(tr_lower("ISTANBUL"), "\u{0131}stanbul");
        assert_eq!(tr_lower("\u{0130}ZM\u{0130}R"), "izmir");
    }

    #[test]
    fn score_separators_and_whitespace_are_normalized() {
        assert_eq!(score_normalize("2 - 1"), "2-1");
        assert_eq!(score_normalize("2\u{2013}1"), "2-1");
        assert_eq!(score_normalize("2\u{2014}1"), "2-1");
        assert_eq!(score_normalize("2 : 1"), "2-1");
    }

    #[test]
    fn invalid_scores_fall_back_to_text_normalization() {
        assert_eq!(
            score_normalize("  TEST MA\u{00c7}I  "),
            "testma\u{00e7}\u{0131}"
        );
        assert_eq!(parse_score("abc"), None);
    }

    #[test]
    fn partial_filters_use_turkish_casing() {
        assert!(contains_tr("\u{0130}stanbulspor", "istanbul"));
        assert!(contains_tr("FENERBAH\u{00c7}E", "fenerbah\u{00e7}e"));
        assert!(!contains_tr("Galatasaray", "fener"));
    }
}
