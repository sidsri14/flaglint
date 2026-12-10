# flaglint

Audit feature-flag definitions for the debt that accumulates silently: a flag nobody
owns, one whose expiry passed a quarter ago, one created "temporarily" that still
defaults to on, and one with no expiry so nothing will ever prompt removal.

Flags are cheap to add and expensive to delete, and every one of the failures below
is a decision that never got made. K001 catches the pattern; the fix is a person
deciding.

## Run

Node 20+, no dependencies:

```sh
node bin/flaglint.js check <flags.ndjson|flags.json>
node bin/flaglint.js check <file> --json --fail-on-high
node bin/flaglint.js check <file> --now 2026-12-11T00:00:00Z
node bin/flaglint.js rules
```

`--now` pins the clock so the output is reproducible in CI.

## Flag shape

```json
{"name":"checkout-v2","owner":"payments-team","created":"2026-11-01",
 "expires":"2027-01-01","default":false,"temporary":false}
```

`created` is required; `expires` is optional in the format and mandatory in practice
(see F003).

## Rules

| id | severity | fires when |
|---|---|---|
| F001 | high | no `owner` recorded |
| F002 | high | `expires` is in the past and the flag is still defined |
| F003 | medium | no `expires` at all |
| F004 | low | created ≥ 180 days ago and still defined |
| F005 | medium | `temporary: true`, `default: true`, and older than 30 days |

Scoring: 100 minus 10 per high, 5 per medium, 2 per low, floored at 0.

## Example

```sh
$ node bin/flaglint.js check examples/flags.ndjson --now 2026-12-11T00:00:00Z
flaglint flaglint/report/v1 flags=3
score=66 high=2 medium=2 low=2 pass=false
HIGH F001 search-ranker Flag has no owner
HIGH F002 search-ranker Flag is past its expiry date and still defined
  why: expired 101 day(s) ago and still in the config
LOW F004 search-ranker Flag is old enough to be stale
  why: created 285 day(s) ago and still defined
MEDIUM F003 ai-summary Flag has no expiry date
MEDIUM F005 ai-summary Flag created as temporary is still on by default
  why: temporary flag has defaulted to on for 558 day(s), so the "off" path is untested
```

`checkout-v2` — owned, expiring in three weeks, default off — stays silent.

## Tests

```sh
npm test
```

13 tests cover normalisation and rejection, each rule's firing and non-firing case,
both age thresholds including their exact boundary, multiple findings on one flag,
scoring and formatting. One test failed first because I had encoded the 180-day
boundary as "strictly older than"; the rule and the test disagreed on the boundary
itself, which is exactly the kind of off-by-one this tool reports on flags.

## Limits

- Reads declarations only; it cannot see whether the flag is still referenced in
  code, or whether the "off" branch is safe to delete.
- No exposure/percentage analysis, so a permanent rollout flag and an A/B test look
  the same here.
- Owner is a string; it does not check that the team still exists.
- `temporary` is self-declared — the flags that hurt most are the ones whose author
  never marked them temporary.

## License

MIT
