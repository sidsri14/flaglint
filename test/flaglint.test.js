import test from "node:test";
import assert from "node:assert/strict";
import {
  normaliseFlag,
  auditFlags,
  countBySeverity,
  scoreOf,
  formatReport,
  ruleSummary,
  STALE_AFTER_DAYS,
  ON_BY_DEFAULT_GRACE_DAYS,
} from "../src/index.js";

const NOW = Date.parse("2026-12-11T00:00:00Z");
const daysAgo = (n) => new Date(NOW - n * 86400000).toISOString();
const daysAhead = (n) => new Date(NOW + n * 86400000).toISOString();
const hit = (flags, id) => auditFlags(flags, { now: NOW }).findings.filter((f) => f.rule === id).length;

const flag = (over = {}) => ({
  name: "checkout-v2",
  owner: "payments-team",
  created: daysAgo(10),
  expires: daysAhead(20),
  default: false,
  temporary: false,
  ...over,
});

test("a healthy flag produces no findings", () => {
  const report = auditFlags([flag()], { now: NOW });
  assert.equal(report.findings.length, 0, JSON.stringify(report.findings));
  assert.equal(report.score, 100);
  assert.equal(report.pass, true);
});

test("normaliseFlag requires a name and a created date", () => {
  assert.throws(() => normaliseFlag({ created: daysAgo(1) }), /no name/);
  assert.throws(() => normaliseFlag({ name: "x" }), /created date is required/);
  assert.throws(() => normaliseFlag({ name: "x", created: "not a date" }), /parseable/);
  assert.throws(() => normaliseFlag(null), TypeError);
});

test("normaliseFlag normalises owner, expiry and booleans", () => {
  const f = normaliseFlag({ name: " a ", owner: "  ", created: daysAgo(1), default: true, temporary: true });
  assert.equal(f.name, "a");
  assert.equal(f.owner, null);
  assert.equal(f.defaultValue, true);
  assert.equal(f.temporary, true);
  assert.equal(f.expiresAt, null);
});

test("F001 flags a flag with no owner", () => {
  assert.equal(hit([flag({ owner: null })], "F001"), 1);
  assert.equal(auditFlags([flag({ owner: null })], { now: NOW }).pass, false);
});

test("F002 flags an expired flag", () => {
  assert.equal(hit([flag({ expires: daysAgo(3) })], "F002"), 1);
  assert.equal(hit([flag({ expires: daysAhead(3) })], "F002"), 0);
});

test("F003 flags a flag with no expiry", () => {
  assert.equal(hit([flag({ expires: null })], "F003"), 1);
  assert.equal(hit([flag({ expires: daysAhead(1) })], "F003"), 0);
});

test("F004 flags a stale flag at the threshold", () => {
  assert.equal(hit([flag({ created: daysAgo(STALE_AFTER_DAYS + 1) })], "F004"), 1);
  assert.equal(hit([flag({ created: daysAgo(STALE_AFTER_DAYS) })], "F004"), 1);
  assert.equal(hit([flag({ created: daysAgo(STALE_AFTER_DAYS - 1) })], "F004"), 0);
});

test("F005 flags a temporary flag left on by default past the grace period", () => {
  assert.equal(hit([flag({ temporary: true, default: true, created: daysAgo(ON_BY_DEFAULT_GRACE_DAYS + 1) })], "F005"), 1);
  assert.equal(hit([flag({ temporary: true, default: true, created: daysAgo(5) })], "F005"), 0);
  assert.equal(hit([flag({ temporary: true, default: false, created: daysAgo(90) })], "F005"), 0);
  assert.equal(hit([flag({ temporary: false, default: true, created: daysAgo(90) })], "F005"), 0);
});

test("one flag can raise several findings", () => {
  const report = auditFlags([flag({ owner: null, expires: daysAgo(1) })], { now: NOW });
  const rules = report.findings.map((f) => f.rule).sort();
  assert.deepEqual(rules, ["F001", "F002"]);
  assert.equal(report.pass, false);
});

test("scoring and counts follow severity weights", () => {
  assert.equal(scoreOf([]), 100);
  assert.equal(scoreOf([{ severity: "high" }]), 90);
  assert.deepEqual(countBySeverity([{ severity: "medium" }, { severity: "low" }]), { high: 0, medium: 1, low: 1 });
});

test("formatReport names the flag and the fix", () => {
  const text = formatReport(auditFlags([flag({ owner: null })], { now: NOW }));
  assert.match(text, /checkout-v2/);
  assert.match(text, /F001/);
  assert.match(text, /fix:/);
});

test("ruleSummary lists five rules in order", () => {
  const rules = ruleSummary();
  assert.equal(rules.length, 5);
  assert.deepEqual(rules.map((r) => r.id), ["F001", "F002", "F003", "F004", "F005"]);
});

test("invalid input throws", () => {
  assert.throws(() => auditFlags("nope"), TypeError);
  assert.throws(() => normaliseFlag(null), TypeError);
});
