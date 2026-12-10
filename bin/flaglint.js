#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { auditFlags, normaliseFlag, formatReport, ruleSummary } from "../src/index.js";

function usage() {
  console.log(`flaglint - audit feature-flag definitions

usage:
  flaglint check <flags.ndjson|flags.json> [--json] [--fail-on-high] [--now <ISO date>]
  flaglint rules
`);
}

const stripBom = (t) => (typeof t === "string" && t.charCodeAt(0) === 0xfeff ? t.slice(1) : t);

function load(text) {
  const trimmed = stripBom(text).trim();
  if (trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed);
    if (!Array.isArray(parsed)) throw new TypeError("a JSON file must contain an array of flags");
    return { flags: parsed.map(normaliseFlag), errors: [] };
  }
  const flags = [];
  const errors = [];
  trimmed.split(/\r?\n/).forEach((line, i) => {
    const l = line.trim();
    if (l === "") return;
    try {
      flags.push(normaliseFlag(JSON.parse(l)));
    } catch (err) {
      errors.push({ line: i + 1, error: err.message });
    }
  });
  return { flags, errors };
}

const [, , command, ...rest] = process.argv;

if (command === "rules") {
  for (const r of ruleSummary()) console.log(`${r.id} ${r.severity.padEnd(6)} ${r.title}`);
  process.exit(0);
}

if (command !== "check" || rest.length === 0) {
  usage();
  process.exit(2);
}

const flags = new Set();
const values = new Map();
const positional = [];
for (let i = 0; i < rest.length; i += 1) {
  const a = rest[i];
  if (!a.startsWith("--")) { positional.push(a); continue; }
  flags.add(a);
  if (a === "--now") { values.set(a, rest[i + 1]); i += 1; }
}

const target = positional[0];
if (!target) {
  usage();
  process.exit(2);
}

let text;
try {
  text = readFileSync(target, "utf8");
} catch (err) {
  console.error(`flaglint: cannot read ${target}: ${err.message}`);
  process.exit(2);
}

let loaded;
try {
  loaded = load(text);
} catch (err) {
  console.error(`flaglint: ${err.message}`);
  process.exit(2);
}

if (loaded.flags.length === 0) {
  console.error(`flaglint: no usable flags in ${target}`);
  process.exit(2);
}

const now = values.has("--now") ? Date.parse(values.get("--now")) : Date.now();
if (Number.isNaN(now)) {
  console.error("flaglint: --now is not a parseable date");
  process.exit(2);
}

const report = { ...auditFlags(loaded.flags, { now }), file: target, parseErrors: loaded.errors };

if (flags.has("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(formatReport(report));
  if (loaded.errors.length) {
    console.log(`\nskipped ${loaded.errors.length} unparseable line(s):`);
    for (const e of loaded.errors.slice(0, 10)) console.log(`  line ${e.line}: ${e.error}`);
  }
}

process.exit(flags.has("--fail-on-high") && !report.pass ? 1 : 0);
