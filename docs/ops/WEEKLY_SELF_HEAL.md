# Weekly health review and self-heal

Every Monday 04:00 UTC, GitHub Actions runs `scripts/ops/weekly-self-heal.mjs`.

1. Probe production routes and score local JSON quality.
2. Ask NVIDIA NIM (`google/gemma-4-31b-it`) to review the snapshot. If `NVIDIA_API_KEY` is missing or the call fails, a rule-based plan is used.
3. Apply only allowlisted repairs: normalize places, repair region labels, attach missing photos, retry empty reviews, refresh unresolved map links.
4. Re-score, write `docs/ops/health/latest.md`, and commit data/report changes to `master` with the same fetch-reset-retry push used by the other data jobs.

The job fails when production routes stay down or a repair command errors, so a broken week is visible in Actions.

Manual run: **Actions → Weekly health review and self-heal → Run workflow**.
