# Test fixtures

These payloads are hand-made. Their field names follow Garmin's public
reference clients and write-ups of the Personal API, not real responses from
this account. When the first real sync runs, compare a few `raw_json` values
with these files and adjust `src/sync/parse.ts` if a field name differs.
