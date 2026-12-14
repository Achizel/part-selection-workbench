# Code and asset provenance

The initial prototype was developed with Codex and Claude Code. The standalone repository uses the drawing-editor version as its starting point. It adds generic sample input, a source/crop resume check, separate pending-fill decisions, malformed-JSON handling, validation tests, and public contribution materials.

No private character image, private operation session, internal conversation, or source-project handoff is included. The project does not claim that the generated sample proves selection accuracy.

## Included illustration

`assets/sample-illustration-original.png` is a new AI-generated image made with the built-in image generation tool on 2026-12-15 JST. No reference image was provided to the generator. The image contains no text or logo. Project-created assets are offered under MIT, without a guarantee of exclusivity or legal clearance for every use.

The prompt asked for an original, front-facing adult bust for an open-source part-selection editor: chestnut hair with distinguishable locks, a teal fabric bow, a blue jacket over a white shirt, and an orange collar ribbon. It requested clean flat-color animation rendering, a light-grey background, no known franchise, no logos, and no watermark. This is a description of the generation request, not a claim of anatomical or motion validation.

The generated source is 1145×1374 pixels, SHA256:

```text
abb17b521bb4acf64e7771d3807b2f55c97ed686a2557c682a7530fdbd4ba566
```

`assets/sample-illustration.png` is the 220×265 working derivative. Pillow `ImageOps.pad` uses Lanczos resampling, preserves the aspect ratio, and pads the remaining edge with grey. The resized image content is 220×264 pixels. It is not a high-resolution segmentation target. Its SHA256 is:

```text
db49f800156ecf0311c88b7d95c02e54da7c25f4a405064cff6829936d15473c
```

The server treats the working derivative as the source for editing coordinates. Mapping it back to the full-resolution sample is not an implemented editing feature.

## Geometric fixture

`demo_fixture.png` is produced by `make_demo.py` using only geometric drawing commands. It remains available for regression tests. It reads no character reference and is not an example of hair or fabric accuracy.

## Dependencies

Dependencies and their notices are listed in `THIRD_PARTY_NOTICES.md`. Their licenses are separate from this project's MIT license.
