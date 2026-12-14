# Verify brush calibration and improve the footprint preview

Suggested label: good first issue.

Scope: index.html, app.js, and regression tests. Brush-width control already exists. Verify that the UI unit matches the radius sent to the server; do not add a duplicate control.

Keep the value in source pixels, independent of canvas zoom. Check the footprint preview and the distinction between diameter and radius. Do not introduce a segmentation model.

Acceptance:

- [ ] Add and subtract strokes use the selected radius.
- [ ] Zooming does not change the source-pixel radius.
- [ ] Selection locks and undo/redo still work.
- [ ] The operation event records the actual radius.
- [ ] Keyboard controls and a real-browser operation check are reported.
