# Part Selection Workbench

イラストの動かしたい部分を選び、境界を確認し、承認して別パーツにするローカル作業台です。

Select the part you want to animate, review its boundary, and extract a layer while preserving the source image. Hair is the first use case. Fabric, ribbons, and ornaments can be selected too, but accuracy on those targets has not been established.

This is an experimental editor, not an automatic avatar generator. Moving/deforming extracted parts, rigging, and PSD export are not implemented.

![Generic sample illustration](assets/sample-illustration.png)

The included sample was generated for this project without a private character reference. The high-resolution source and its resized working copy are included. See [asset provenance](docs/provenance.md).

## Run locally

Use Python 3.11 to 3.13. Local checks used Python 3.13 on Windows. Other environments need verification.

```sh
git clone https://github.com/Achizel/part-selection-workbench.git
cd part-selection-workbench
python -m venv .venv
```

Activate the environment on Windows PowerShell:

```powershell
.venv\Scripts\Activate.ps1
```

On macOS or Linux:

```sh
source .venv/bin/activate
```

Then install dependencies and start the app:

```sh
python -m pip install -r requirements.txt
python server.py
```

Open **http://127.0.0.1:8795/**. Use `127.0.0.1`, not `localhost`; the server checks the Host header. Stop with Ctrl+C. Do not expose this development server to a network.

## Try one part

1. Choose **一筆** and trace the center of a hair lock or ribbon from its proposed root to its tip.
2. Adjust **手ブレ補正** for stroke stabilization and **束の太さ** for the proposal's search width.
3. Review the translucent candidate. Correct it with **足す** or **消す**. The brush width is adjustable.
4. Move the provisional root if needed. Confirm the name and ownership group.
5. Choose **採用してパーツ化** to extract it. Or choose **今回は動かさない** / **対象ではない**. Releasing a selection is not a rejection.
6. Request a provisional fill or keep the hole. Decide before extracting another part.
7. Compare the base with the composite. Export PNG layers and history with **書き出し**.

Space-drag pans the view. The wheel zooms. Ctrl+Z undoes and Ctrl+Shift+Z redoes. Esc releases a selection. Ownership and drawing order are separate views in the layer panel. Selecting a part does not automatically zoom.

## Current limits

- GrabCut uses the stroke, width, and image colors. It does not understand the meaning of a hair lock or object. The candidate remains constrained by a search band.
- Stabilization smooths hand input. It does not prove that the proposed boundary matches the intended part.
- Telea fills a hole from nearby pixels. The result can be blurred. It is not a drawing of the true hidden surface or root.
- The working crop is **220×265 pixels**. The bundled illustration is downsampled to that size. Enlarging the view does not recover fine detail.
- Movement preview, deformation, physics, rigging, PSD export, model training, and optional model-backed selection engines are future tasks.
- Existing private prototype sessions are not imported automatically. This standalone version has its own browser storage key.

## Your own image

Use artwork you have permission to edit. Configure a 220×265 crop in source pixels. The original file is read only.

```powershell
$env:PART_WORKBENCH_SOURCE = 'D:/art/my-image.png'
$env:PART_WORKBENCH_RECT = '[0,0,220,265]'
python server.py
```

```sh
PART_WORKBENCH_SOURCE=/path/to/image.png PART_WORKBENCH_RECT='[0,0,220,265]' python server.py
```

The rectangle is `[left, top, right, bottom]`. Changing the source or crop requires a new session. No image-upload or external-model API is built in.

For a geometric regression fixture instead of an illustration:

```powershell
$env:PART_WORKBENCH_SOURCE = (Resolve-Path ./demo_fixture.png).Path
python server.py
```

## Save and resume

The app writes images, masks, and append-only events to `sessions/`. Browser storage remembers the active session. The exported ZIP includes images, coordinates, source hashes, decisions, and history. It can contain private information; inspect it before sharing. Sessions and ZIPs are ignored by Git.

Measurements describe the mask and stroke in image pixels. They do not predict sway amplitude, hidden surface area, correction effort, or rigging cost. See [the record contract](docs/data-contract.md).

## Help improve the workflow

We welcome browser UI, image-processing, documentation, and testing contributions. Drawing and Live2D workflow reviews are useful without code. Japanese and English reports are accepted.

Start with [CONTRIBUTING.md](CONTRIBUTING.md), the [scoped tasks](docs/issue-drafts/README.md), or the repository's Issues. The first tasks focus on fresh-environment setup, a responsive workspace, and larger working images. Do not submit private artwork or raw sessions.

## Checks

```sh
python test_workbench.py
node --check app.js
```

Python tests cover the tool's contracts, not artwork correctness. Browser interaction checks are separate. A passing test is not an independent security audit or animation-quality approval.

## License and provenance

Project code, documentation, and included project-created sample assets are offered under [MIT](LICENSE). Third-party dependencies retain their own terms; notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

The initial prototypes were developed with Codex and Claude Code. This independent version adapts the drawing-editor UI and adds portable sample input, validation fixes, tests, and contribution materials. No private character artwork, private operation sessions, or internal handoff documents are included.
