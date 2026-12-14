# Contributing

The project is MIT-licensed. Use the workflow below for contributions. Do not include private artwork, sessions, or credentials.

## Choose a task

Read the README and the relevant task in `docs/issue-drafts/`. Comment on the published Issue before starting a large change. Report the intended change and how you will check it. Japanese and English reports are accepted.

Keep a pull request limited to one task. A documentation fix or reproducible bug report is useful without code changes. Do not replace the selection engine or introduce external services without prior discussion.

## Keep the editing contract

- Leave the source file unchanged.
- Show a candidate before extraction. Require explicit approval.
- Treat extraction approval and fill acceptance as separate decisions.
- Keep part ownership separate from drawing order.
- Keep view markers out of exported pixels.
- Preserve undo/redo and the append-only event log.
- Do not treat selection release as rejection. `not_now` and `not_target` are distinct decisions. `not_hair` remains accepted for hair-specific records.
- Keep measurement separate from prediction. Do not infer physical motion limits from mask length alone.

## Run checks

Use the setup in the README. Run `python test_workbench.py` and `node --check app.js` before submitting code. For UI changes, also operate the page in a real browser. Include the browser, viewport, actions, and observed result. A screenshot must use the provided sample or artwork you can share.

Do not describe a passing test as proof of segmentation accuracy or finished animation quality. Add a regression test for a bug when possible.

## Protect contributor data

Do not commit private artwork, operation sessions, exported ZIP files, credentials, personal paths, or model weights. Use the provided fixture. If another asset is needed, document its source and permission before including it.

Avoid uploading image logs as bug reports. Describe the steps and include a minimal sanitized example instead.

## Submit a pull request

State the Issue, changed behavior, checks, and remaining limits. If AI tools helped, say which files or tasks they helped with. Review generated code yourself. Do not copy code with unknown origin or permissions.

Do not promise a review deadline or acceptance on behalf of the maintainer. Contributor credit should follow the actual contribution. This preparation does not offer payment, employment, or transfer of ownership.
