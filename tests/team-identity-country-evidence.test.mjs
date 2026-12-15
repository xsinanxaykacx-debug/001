import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const readJson = async path => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8").then(s => s.replace(/^\\uFEFF/, "")));
const [evidence, classification, proposals] = await Promise.all([
  readJson("../team-identity-country-evidence-v1.json"),
  readJson("../league-competition-classification.json"),
  readJson("../team-identity-proposals-v1.json")
]);

test("country evidence artifact remains review-only and non-mutating", () => {
  assert.equal(evidence.status, "EVIDENCE_ONLY_NOT_APPROVED");
  assert.equal(evidence.applied, false);
  assert.equal(evidence.policy.no_country_is_auto_assigned, true);
  assert.equal(evidence.policy.no_team_merge_or_rename, true);
  assert.equal(evidence.policy.no_database_write, true);
  assert.equal(evidence.policy.organization_mapping_modified, false);
});

test("all 37 proposal identities are represented in evidence report", () => {
  const identities = evidence.candidates.flatMap(candidate => candidate.identities);
  assert.equal(identities.length, proposals.summary.proposed_identities);
  assert.equal(evidence.candidates.length, proposals.summary.candidate_team_names);
  assert.equal(evidence.source.team_league_pairs_for_candidates, 307);
});

test("every listed evidence title has an exact country-label match in source classification", () => {
  const byTitle = new Map(classification.items.map(item => [item.raw_title, item]));
  for (const candidate of evidence.candidates) {
    for (const identity of candidate.identities) {
      for (const item of identity.evidence) {
        assert.equal(byTitle.get(item.raw_title)?.geography_or_organizer, identity.country);
      }
    }
  }
});

test("unresolved country proposals remain visible instead of being guessed", () => {
  const unresolved = evidence.candidates.flatMap(candidate =>
    candidate.identities.filter(identity => identity.evidence_title_count === 0)
      .map(identity => `${candidate.team_name}::${identity.country}`)
  );
  assert.deepEqual(unresolved.sort(), ["Al Ahli::Bahreyn", "Platense::Honduras"]);
});
