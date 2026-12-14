# Extend the record contract for decisions and coordinate transforms

Suggested label: help wanted.

Scope: server.py, project/event fixtures, tests. Keep the contract limited to what the selection trial writes.

The current records already distinguish adoption, `not_now`, `not_target`, and hair-specific `not_hair`. Keep selection release and negative decisions distinct. Extend and test the schema only as required by a declared editing trial.

Crop/source pixels and normalized crop coordinates are already stored. Make working-image size configurable and test mappings to larger images with explicit transforms and source hashes. Do not hardcode a character's registration scale as a universal standard.

Acceptance:

- [ ] Existing sessions migrate without changing masks or silently approving candidates.
- [ ] Rejection reason is a fixed value with optional explanatory text.
- [ ] The same part can have ownership independent of drawing order.
- [ ] Transform round trips have a documented tolerance and invalid source versions are rejected.
- [ ] Measured geometry and conditional predictions have separate fields; unknown predictions stay unknown.

No automatic learning is required for this issue.
