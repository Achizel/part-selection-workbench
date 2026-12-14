# Evaluate and improve centerline selection

Suggested label: help wanted.

Scope: app.js, server.py, and tests. Centerline selection and tether-style stabilization already exist. Discuss changes to the stroke-to-region algorithm before implementing them.

The tool stores the stabilized stroke and raw sample count, not the full raw trace. Evaluate whether retaining the raw trace is needed for a declared comparison. Treat the first point as a proposed root that the user can move. Keep polygon selection available.

Acceptance:

- [ ] Adjustable smoothing affects the displayed curve without losing the original input.
- [ ] The proposed region is a translucent mask, not a claimed ground truth.
- [ ] The user can correct the region and root before extraction.
- [ ] Compare this interaction with enclosure on the same declared fixture and target.
- [ ] Report active editing time and correction actions separately from model or idle time.

Do not claim that the prototype is faster before the comparison. Do not train or download a model as an implicit dependency of this issue.
