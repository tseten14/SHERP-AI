# Verification

- Run `npm test` for React and API client tests.
- Run `npm run test:backend` with a disposable local `TEST_DATABASE_URL`. The tests create an isolated schema and cover geometry, review, migration permissions, model configuration, scan leases, deduplication, exports, and split behavior.
- Run `python3.11 tests/check_history.py` after the first commit. It prints paths for any detected artifact or plausible credential, without printing secret contents.
- For a live verification run, see the three-cell pilot in the root README. Keep test writes out of the production project unless the purpose is to validate a dedicated empty deployment.
