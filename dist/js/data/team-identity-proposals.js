import { trLower } from "../core/score.js";

const DEFAULT_PROPOSALS_URL = new URL("../../../team-identity-proposals-v1.json", import.meta.url).href;
let cachedLoad = null;

export function normalizeTeamIdentityPart(value) {
  return trLower(String(value ?? "").trim()).replace(/\\s+/g, " ");
}

export function buildProposedTeamIdentityKey(country, teamName) {
  const normalizedCountry = normalizeTeamIdentityPart(country);
  const normalizedTeam = normalizeTeamIdentityPart(teamName);
  if (!normalizedCountry || !normalizedTeam) return null;
  return `${normalizedCountry}::${normalizedTeam}`;
}

export function validateTeamIdentityProposals(data) {
  const errors = [];
  if (!data || data.artifact !== "team-identity-proposals-v1") errors.push("Beklenmeyen öneri dosyası.");
  if (data?.applied !== false || data?.status !== "PROPOSED_NOT_APPLIED") errors.push("Öneri dosyası uygulanmamış durumda değil.");
  if (data?.policy?.automatic_merge !== false) errors.push("Otomatik birleştirme kapalı değil.");
  if (data?.policy?.database_write !== false) errors.push("Veritabanı yazımı kapalı değil.");
  if (data?.policy?.organization_mapping_modified !== false) errors.push("Organizasyon haritası koruma ilkesi doğrulanamadı.");
  if (!Array.isArray(data?.candidates)) errors.push("candidates dizisi bulunamadı.");
  const identities = (data?.candidates || []).flatMap(candidate => candidate?.identities || []);
  for (const identity of identities) {
    if (!identity?.country || !identity?.team_name || identity?.identity_key !== `${identity.country}::${identity.team_name}`) {
      errors.push("Geçersiz ülke kapsamlı kimlik kaydı.");
      break;
    }
    if (identity.approval_status !== "PENDING_MANUAL_REVIEW" || identity.merge_decision !== "NOT_APPROVED") {
      errors.push("Onaylanmamış kimlik kaydı beklenen inceleme durumunda değil.");
      break;
    }
  }
  if (data?.summary?.proposed_identities !== identities.length) errors.push("Önerilen kimlik sayısı özetiyle uyuşmuyor.");
  return { valid: errors.length === 0, errors, identityCount: identities.length };
}

export function findTeamIdentityProposals(data, teamName, country = "") {
  const validation = validateTeamIdentityProposals(data);
  if (!validation.valid) return { status: "INVALID_PROPOSAL_DATA", matches: [], validation };
  const teamKey = normalizeTeamIdentityPart(teamName);
  const countryKey = normalizeTeamIdentityPart(country);
  if (!teamKey) return { status: "MISSING_TEAM_NAME", matches: [], validation };

  const matches = [];
  for (const candidate of data.candidates) {
    if (normalizeTeamIdentityPart(candidate.team_name) !== teamKey) continue;
    for (const identity of candidate.identities || []) {
      if (!countryKey || normalizeTeamIdentityPart(identity.country) === countryKey) {
        matches.push({
          ...identity,
          approval_status: "PENDING_MANUAL_REVIEW",
          merge_decision: "NOT_APPROVED"
        });
      }
    }
  }
  if (!matches.length) return { status: "NO_PROPOSAL", matches, validation };
  return {
    status: countryKey ? "COUNTRY_PROPOSAL_PENDING_REVIEW" : "COUNTRY_REQUIRED_FOR_DISAMBIGUATION",
    matches,
    validation
  };
}

export async function loadTeamIdentityProposals({ url = DEFAULT_PROPOSALS_URL, forceReload = false } = {}) {
  if (forceReload) cachedLoad = null;
  if (!cachedLoad) {
    cachedLoad = fetch(url, { cache: "no-cache" })
      .then(response => {
        if (!response.ok) throw new Error(`Takım kimliği önerileri yüklenemedi: HTTP ${response.status}`);
        return response.json();
      })
      .then(data => {
        const validation = validateTeamIdentityProposals(data);
        if (!validation.valid) throw new Error(`Takım kimliği öneri dosyası geçersiz: ${validation.errors.join(" ")}`);
        return data;
      })
      .catch(error => {
        cachedLoad = null;
        throw error;
      });
  }
  return cachedLoad;
}
