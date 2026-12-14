# Improve the existing workspace at narrow widths

Suggested labels: help wanted, design.

Scope: index.html, style.css, app.js. A drawing-editor layout already exists. Submit a narrow-window layout sketch before changing it. Do not copy proprietary application icons or artwork.

Preserve the central canvas, left tools, top settings, and right layers on desktop. Make the panels usable at 390px and 768px widths without covering all of the canvas.

Acceptance:

- [ ] Space-drag pans the view and wheel zoom anchors at the pointer.
- [ ] Panning and zooming do not change source coordinates or edit history.
- [ ] Candidate number, visibility, and lock state stay readable.
- [ ] Only the selected part can be edited; selection release stays accessible.
- [ ] Candidate confirmation does not require scrolling through a long form.
- [ ] No unexpected auto-zoom on selection.

Provide desktop and narrow-window browser checks using the fixture. Selection accuracy is a separate issue.
