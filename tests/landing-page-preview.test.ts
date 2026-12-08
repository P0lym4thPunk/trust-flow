import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { LIFECYCLE_PREVIEW_SCENARIOS } from "../src/components/LifecyclePreview";

test("lifecycle preview covers the intended journey and the major failure paths", () => {
  const ids = new Set(LIFECYCLE_PREVIEW_SCENARIOS.map((scenario) => scenario.id));

  assert.equal(LIFECYCLE_PREVIEW_SCENARIOS.length, 9);
  for (const requiredId of [
    "intended-success",
    "invite-failure",
    "identity-conflict",
    "terms-change",
    "funding-failure",
    "work-review",
    "release-failure",
    "dispute-cancellation",
    "verification-retry",
  ]) {
    assert.ok(ids.has(requiredId), "Missing preview scenario: " + requiredId);
  }
});

test("every preview scenario explains the state, funds, next actor and recovery", () => {
  for (const scenario of LIFECYCLE_PREVIEW_SCENARIOS) {
    assert.ok(["documented", "inferred", "unproven"].includes(scenario.status));
    assert.ok(scenario.summary.trim().length > 20, scenario.id + " needs a summary");
    assert.ok(scenario.whatYouSee.trim().length > 20, scenario.id + " needs a user-visible state");
    assert.ok(scenario.funds.trim().length > 20, scenario.id + " needs a funds explanation");
    assert.ok(scenario.next.trim().length > 20, scenario.id + " needs a next actor");
    assert.ok(scenario.recovery.trim().length > 20, scenario.id + " needs a recovery explanation");
  }
});

test("the happy path is clearly marked unproven until escrow execution exists", () => {
  const success = LIFECYCLE_PREVIEW_SCENARIOS.find(
    (scenario) => scenario.id === "intended-success"
  );

  assert.ok(success);
  assert.equal(success.status, "unproven");
  assert.match(success.funds, /not a live transaction/i);
  assert.match(success.funds, /does not execute Trustless Work funding or release/i);
});


test("public landing copy keeps preview primary and unverified capabilities qualified", () => {
  const landing = readFileSync(
    new URL("../src/components/LandingPage.tsx", import.meta.url),
    "utf8"
  );
  const agreementRoom = readFileSync(
    new URL("../src/components/AgreementDetailRoom.tsx", import.meta.url),
    "utf8"
  );
  const workspace = readFileSync(
    new URL("../src/components/ConversationalWorkspace.tsx", import.meta.url),
    "utf8"
  );
  const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");

  assert.match(landing, /See how it works/);
  assert.match(landing, /Sign in/);
  assert.match(landing, /No real funds move/);
  assert.match(landing, /Actual Testnet fee distribution is still being verified/);
  assert.doesNotMatch(landing, /1% platform fee, borne by the client/i);
  assert.doesNotMatch(landing, /independent human resolver accepted by both parties/i);
  assert.doesNotMatch(agreementRoom, /1% \(paid by funder\)/);
  assert.match(agreementRoom, /Not live or Testnet-verified/);

  // The workspace amount step must use the same deduction model: the agreed
  // amount is funded, the 1% platform fee comes out of escrow on release, and
  // the separate protocol fee is only described as applicable-if-proven.
  assert.doesNotMatch(workspace, /1% platform fee applies to the client/i);
  assert.doesNotMatch(workspace, /applies to the client or funder/i);
  assert.match(workspace, /deducted from escrow on release/i);
  assert.match(workspace, /not charged on top/i);
  assert.match(workspace, /0\.3% Trustless Work protocol fee if applicable/i);
  assert.match(workspace, /not live or Testnet-verified/i);

  // Page metadata must not present terms or wallets as already verified.
  assert.doesNotMatch(indexHtml, /preparing verified terms and wallets/i);
  assert.doesNotMatch(indexHtml, /verified terms and wallets/i);
});

test("lifecycle preview has no API calls or automatic progression", () => {
  const preview = readFileSync(
    new URL("../src/components/LifecyclePreview.tsx", import.meta.url),
    "utf8"
  );

  assert.doesNotMatch(preview, /fetch\s*\(/);
  assert.doesNotMatch(preview, /\/api\//);
  assert.doesNotMatch(preview, /setInterval|setTimeout/);
  assert.match(preview, /onPointerUp/);
  assert.match(preview, /Previous lifecycle scenario/);
  assert.match(preview, /Next lifecycle scenario/);
});
