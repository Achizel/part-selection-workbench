# Compare a promptable selection engine with the existing baseline

Suggested label: research.

Scope: a separate engine adapter and a short comparison report. SAM is a candidate, not an adopted dependency. Start with a design note.

Keep raw selections, masks, approvals, and history independent of the engine. Document code/weight permissions, hardware, setup size, runtime, and any external transmission before installing dependencies.

Acceptance:

- [ ] The existing GrabCut demo works when the optional engine is absent.
- [ ] Compare the same target regions and acceptance criteria.
- [ ] Record positive and negative prompts and resulting mask versions.
- [ ] Report correction count and active user time, not only a segmentation score.
- [ ] Do not claim performance on arbitrary images from a hair-only sample.

No external service, paid API, model download, or online training is authorized merely by posting this issue.
