# Editing record contract

The project stores work in a 220×265 crop. Each coordinate has a crop-pixel form, a source-pixel form named `sheet` for compatibility, and a normalized crop form. A separate `crop_to_source` transform records the offset. No character-specific registration scale is assumed.

`project.json` stores the source filename and hashes, crop rectangle, current base, candidate library, approved parts, pending fill, revision, and undo/redo stacks.

`events.jsonl` is append only. Events include a sequence number, UTC time, action, payload, and source hash. Source hashes and crop hashes are checked on resume. The source image file is never overwritten.

Candidates contain a version ID, stable entry ID, mask/hash, method/parameters, root/tip, proposed-root provenance, measured values, and decision history. A stroke record stores the stabilized line, input sample count, and stabilizer setting. It does not currently retain the full raw pointer trace.

Candidate state values are `candidate`, `adopted`, `not_now`, `not_target`, and the hair-specific compatibility value `not_hair`. Selection release is an action, not one of those decisions. A negative decision can be restored while its event remains in history.

Parts contain source-position PNGs, root metadata, ownership group `belongsTo`, and drawing order `drawOrder`. Changing drawing order does not change ownership. A selection lock in the browser prevents editing other rows. It is an interaction safeguard, not multi-user access control.

Fill is a separate proposal. Extraction approval does not accept the fill. The user must accept the fill or retain the hole before starting another extraction. Fill pixels outside the target hole remain unchanged.

Geometry fields report area, external-contour length, region count, stroke length, root-to-tip distance, and a bounding box. Contour length uses external contours and does not include inner holes. These are measurements, not predictions of motion range, hidden area, or labor.

Export includes source metadata, per-part layers, history, and a `propose_only` recipe. ZIP import, private-prototype session migration, learning, and unattended approval are not implemented.
