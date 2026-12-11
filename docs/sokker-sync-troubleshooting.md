# Sokker Sync: valid historical report with an unavailable current profile

## Week 1221 diagnosis

The reported import received 24 reports and accepted 23. Player `40425730` was rejected with
`team.id` and eight `skills.*` errors. In the mapper, these errors come from validation of
the **current player profile**, after the historical report has already passed validation.
They do not establish that the historical report is incomplete.

Previously, the profile error also discarded the historical report. This can explain both
`INVALID_SOURCE_TRAINING_REPORT` and `SUMMARY_SKILL_UP_MISMATCH` (10 parsed versus 11 expected).
The formation counts, 13 parsed and 13 expected, already match; the diagnostic's `summaryCount`
and `parsedCount` refer to formation reports, not skill ups.

A profile without a valid team and with hidden skills is consistent with a departed player.
The supplied diagnostic does not establish the player's actual status, the raw field values,
or the missing report's skill-up count. A synthetic regression reproduces the failure using
`team.id = 0`, hidden profile skills and a complete historical report with one skill up.

## Import flow and correction

`POST /api/imports/sokker-sync` loads current club data and the training summary, selects the
latest applicable source week, and requests `/api/training?week=1221`. It parses historical
reports, obtains the live roster from `/api/training/players`, and hydrates missing live profiles
through `/api/player/{id}`. Validation compares report counts and skill ups with the summary
before persistence is allowed. Inconsistent snapshots are retried up to three times, with a
60-second delay and a five-minute overall window.

The mapper now validates historical reports independently of current profiles. A valid report
is retained even when the accompanying profile fails validation. Only valid profiles become
roster candidates; the loader hydrates live players as needed. Departed players retain their
historical report without returning to the current roster. Report validation, exact-week skill
recovery, duplicate checks and summary checksums remain in force.

Retrying alone cannot repair a persistent profile rejection. After deploying the correction,
retry the complete import. If report fields themselves are incomplete, the import still rejects
the snapshot without saving changes.

## Reproduction

From the `atlas` repository root, run:

```sh
npm test -- src/application/__tests__/sokker-sync-retry.test.ts
```

The `Sokker week 1221 profile regression` suite builds a synthetic response with 10 advanced,
13 formation and one missing report. Ten skill ups belong to active players and one to player
`40425730`, whose current profile has no valid team and hides its eight core skills. Before the
fix this produces 23 accepted reports and fails validation; after the fix it retains all 24,
matches the 11 skill ups, and excludes that player from the live roster. Additional cases verify
that incomplete reports remain rejected and active players with invalid profiles are hydrated.

This reproduction uses fixtures and mocks; it does not authenticate against Sokker or import
production data. To confirm the original incident, inspect the authenticated training response
for `40425730`: compare `player.team`, `player.skills`, `report.skills`, `report.skillsChange.up`
and live-roster membership. Do not include credentials or session cookies in diagnostic captures.
