// Feature-flag hygiene.
//
// Flags are cheap to add and expensive to remove. The failures this catches are the
// boring ones that compound: a flag nobody owns, one whose expiry date passed two
// quarters ago, one created "temporarily" and still on by default, and one with no
// expiry at all so nothing will ever prompt its removal.
//
// It reads a declaration of your flags. It cannot see whether the flag is still
// referenced in code, whether it is safe to remove, or what percentage of traffic it
// gates. The README says so.

const DAY_MS = 24 * 60 * 60 * 1000;

export const STALE_AFTER_DAYS = 180;
export const ON_BY_DEFAULT_GRACE_DAYS = 30;

const parseDate = (value, label) => {
  if (value === null || value === undefined) return null;
  const t = value instanceof Date ? value.getTime() : Date.parse(value);
  if (Number.isNaN(t)) throw new TypeError(`${label} is not a parseable date: ${JSON.stringify(value)}`);
  return t;
};

export function normaliseFlag(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("flag must be an object");
  const name = raw.name ?? raw.key;
  if (typeof name !== "string" || name.trim() === "") throw new TypeError("flag has no name");

  const createdAt = parseDate(raw.created ?? raw.createdAt, `${name}: created`);
  if (createdAt === null) throw new TypeError(`${name}: created date is required`);

  return {
    name: name.trim(),
    owner: typeof raw.owner === "string" && raw.owner.trim() !== "" ? raw.owner.trim() : null,
    createdAt,
    expiresAt: parseDate(raw.expires ?? raw.expiresAt ?? null, `${name}: expires`),
    defaultValue: raw.default === true || raw.defaultValue === true,
    temporary: raw.temporary === true,
  };
}

const daysSince = (then, now) => Math.floor((now - then) / DAY_MS);

export const RULES = [
  {
    id: "F001",
    severity: "high",
    title: "Flag has no owner",
    test(flag) {
      if (flag.owner) return null;
      return "nobody owns this flag, so nobody will ever decide to turn it off";
    },
    fix: "Record a team or person as owner; an unowned flag is permanent by default.",
  },
  {
    id: "F002",
    severity: "high",
    title: "Flag is past its expiry date and still defined",
    test(flag, ctx) {
      if (flag.expiresAt === null) return null;
      if (flag.expiresAt > ctx.now) return null;
      return `expired ${daysSince(flag.expiresAt, ctx.now)} day(s) ago and still in the config`;
    },
    fix: "Remove the flag, delete the dead branch, and ship the behaviour it was gating.",
  },
  {
    id: "F003",
    severity: "medium",
    title: "Flag has no expiry date",
    test(flag) {
      if (flag.expiresAt !== null) return null;
      return "no expiry means nothing will ever prompt its removal";
    },
    fix: "Set an expiry at creation; the date is a promise to revisit, not a deadline for the deploy.",
  },
  {
    id: "F004",
    severity: "low",
    title: "Flag is old enough to be stale",
    test(flag, ctx) {
      const age = daysSince(flag.createdAt, ctx.now);
      if (age < STALE_AFTER_DAYS) return null;
      return `created ${age} day(s) ago and still defined`;
    },
    fix: "Re-evaluate: either it gated a launch that finished, or it is now a config switch that should be named as one.",
  },
  {
    id: "F005",
    severity: "medium",
    title: "Flag created as temporary is still on by default",
    test(flag, ctx) {
      if (!flag.temporary || !flag.defaultValue) return null;
      const age = daysSince(flag.createdAt, ctx.now);
      if (age < ON_BY_DEFAULT_GRACE_DAYS) return null;
      return `temporary flag has defaulted to on for ${age} day(s), so the "off" path is untested`;
    },
    fix: "Decide the final state, then delete the flag; a temporary default that never flips hides an untested branch.",
  },
];

const WEIGHT = { high: 10, medium: 5, low: 2 };

export function auditFlags(flags, { now = Date.now() } = {}) {
  if (!Array.isArray(flags)) throw new TypeError("flags must be an array");
  const normalised = flags.map((f) => (f && typeof f.createdAt === "number" ? f : normaliseFlag(f)));
  const ctx = { now };

  const findings = [];
  for (const flag of normalised) {
    for (const rule of RULES) {
      let message = null;
      try {
        message = rule.test(flag, ctx);
      } catch {
        message = null;
      }
      if (message) {
        findings.push({
          rule: rule.id,
          severity: rule.severity,
          title: rule.title,
          flag: flag.name,
          message,
          fix: rule.fix,
        });
      }
    }
  }

  return {
    schema: "flaglint/report/v1",
    flags: normalised.length,
    findings,
    counts: countBySeverity(findings),
    score: scoreOf(findings),
    pass: findings.every((f) => f.severity !== "high"),
  };
}

export function countBySeverity(findings) {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity] += 1;
  return counts;
}

export function scoreOf(findings) {
  const penalty = findings.reduce((sum, f) => sum + (WEIGHT[f.severity] ?? 0), 0);
  return Math.max(0, 100 - penalty);
}

export function formatReport(report) {
  const lines = [
    `flaglint ${report.schema} flags=${report.flags}`,
    `score=${report.score} high=${report.counts.high} medium=${report.counts.medium} low=${report.counts.low} pass=${report.pass}`,
  ];
  for (const f of report.findings) {
    lines.push(`${f.severity.toUpperCase()} ${f.rule} ${f.flag} ${f.title}`);
    lines.push(`  why: ${f.message}`);
    lines.push(`  fix: ${f.fix}`);
  }
  if (report.findings.length === 0) lines.push("no findings");
  return lines.join("\n");
}

export function ruleSummary() {
  return RULES.map((r) => ({ id: r.id, severity: r.severity, title: r.title }));
}

export { DAY_MS };
