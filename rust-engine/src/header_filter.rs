use crate::tr_lower;

const HARIC_TUTULAN_SUTUNLAR: [&str; 17] = [
    "tarih",
    "saat",
    "lig/sezon",
    "ev sahibi",
    "deplasman",
    "ma\u{00E7}",
    "iy skor",
    "skor",
    "ma\u{00E7} durumu",
    "ma\u{00E7} id",
    "ma\u{00E7} \u{0131}d",
    "iddaa kodu",
    "kaynak url",
    "ar\u{015F}iv sayfa durumu",
    "arsiv sayfa durumu",
    "ma\u{00E7} i\u{0307}d",
    "i\u{0307}ddaa kodu",
];

const HARIC_TUTULAN_KALIPLAR: [&str; 18] = [
    "periyot",
    "say\u{0131}",
    "148,5",
    "149,5",
    "150,5",
    "151,5",
    "152,5",
    "153,5",
    "73,5",
    "74,5",
    "75,5",
    "76,5",
    "77,5",
    "78,5",
    "79,5",
    "71,5",
    "72,5",
    "uzt. dahil",
];

pub fn futbol_baslik_mi(baslik: &str) -> bool {
    let baslik = baslik.trim();

    if baslik.is_empty() {
        return false;
    }

    let normalize = tr_lower(baslik);

    if HARIC_TUTULAN_SUTUNLAR.contains(&normalize.as_str()) {
        return false;
    }

    HARIC_TUTULAN_KALIPLAR
        .iter()
        .all(|kalip| !normalize.contains(kalip))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_headers_are_excluded() {
        assert!(!futbol_baslik_mi(""));
        assert!(!futbol_baslik_mi("   "));
    }

    #[test]
    fn actual_csv_metadata_headers_are_excluded() {
        for header in [
            "Tarih",
            "Saat",
            "Lig/Sezon",
            "Ev Sahibi",
            "Deplasman",
            "Ma\u{00E7}",
            "\u{0130}Y Skor",
            "Skor",
            "Ma\u{00E7} Durumu",
            "Ma\u{00E7} ID",
            "\u{0130}ddaa Kodu",
            "Kaynak URL",
            "Ar\u{015F}iv Sayfa Durumu",
        ] {
            assert!(!futbol_baslik_mi(header), "Ba?l?k: {header}");
        }
    }

    #[test]
    fn excluded_patterns_are_case_insensitive() {
        for header in [
            "1. Periyot Sonucu",
            "Toplam Gol Say\u{0131}s\u{0131}",
            "Toplam 148,5",
            "Toplam 153,5",
            "Toplam 71,5",
            "Ma\u{00E7} Sonucu (Uzt. Dahil) | 1",
        ] {
            assert!(!futbol_baslik_mi(header), "Ba?l?k: {header}");
        }
    }

    #[test]
    fn valid_market_headers_are_kept() {
        for header in [
            "Ma\u{00E7} Sonucu | 1",
            "Kar\u{015F}\u{0131}l\u{0131}kl\u{0131} Gol | Var",
            "Toplam Gol | 2,5 \u{00DC}st",
            "\u{0130}lk Yar? Sonucu | 1",
            "Korner Alt/\u{00DC}st | 9,5",
        ] {
            assert!(futbol_baslik_mi(header), "Ba?l?k: {header}");
        }
    }
}
