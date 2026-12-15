import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  buildProposedTeamIdentityKey,
  findTeamIdentityProposals,
  validateTeamIdentityProposals
} from "../dist/js/data/team-identity-proposals.js";

const proposals = JSON.parse(await readFile(new URL("../team-identity-proposals-v1.json", import.meta.url), "utf8"));

test("proposal artifact validates without approving or applying identities", () => {
  const result = validateTeamIdentityProposals(proposals);
  assert.equal(result.valid, true, result.errors.join("; "));
  assert.equal(result.identityCount, 37);
  assert.equal(proposals.applied, false);
});

test("country-scoped identity key requires both country and team", () => {
  assert.equal(buildProposedTeamIdentityKey("Kuveyt", "Al Arabi"), "kuveyt::al arabi");
  assert.equal(buildProposedTeamIdentityKey("", "Al Arabi"), null);
  assert.equal(buildProposedTeamIdentityKey("Kuveyt", ""), null);
});

test("same-name clubs remain separate proposal records by country", () => {
  const qatar = findTeamIdentityProposals(proposals, "Al Arabi", "Katar");
  const kuwait = findTeamIdentityProposals(proposals, "Al Arabi", "Kuveyt");
  assert.equal(qatar.matches.length, 1);
  assert.equal(kuwait.matches.length, 1);
  assert.equal(qatar.matches[0].identity_key, "Katar::Al Arabi");
  assert.equal(kuwait.matches[0].identity_key, "Kuveyt::Al Arabi");
});

test("ambiguous team lookup returns every country proposal and explicitly requests country", () => {
  const result = findTeamIdentityProposals(proposals, "Al Arabi");
  assert.equal(result.status, "COUNTRY_REQUIRED_FOR_DISAMBIGUATION");
  assert.equal(result.matches.length, 4);
});

test("proposal lookup never returns an approved or mergeable identity", () => {
  const result = findTeamIdentityProposals(proposals, "Platense", "Arjantin");
  assert.equal(result.matches[0].approval_status, "PENDING_MANUAL_REVIEW");
  assert.equal(result.matches[0].merge_decision, "NOT_APPROVED");
});
