# Preview movement of only the selected extracted part

Suggested label: help wanted.

Scope: app.js and renderer tests. Start with translation and pivoted rotation, not a physics or rigging engine.

Let the user move an approved part and see the base under it. Do not move other parts. Keep the source image and original-position asset unchanged. Store preview transforms separately from ownership and source coordinates.

Acceptance:

- [ ] Only the selected part translates or rotates.
- [ ] Reset returns it to its original position without pixel resampling of the saved asset.
- [ ] Undo/redo restores transform state.
- [ ] Unfilled holes and provisional fills remain distinguishable.
- [ ] View-only markers are absent from exported layer PNGs.
- [ ] The UI calls this a movement preview, not a rig or physics pass.

Do not infer a safe motion range from part length alone.
