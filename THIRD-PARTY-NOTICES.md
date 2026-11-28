# Third-party notices

Generated from package-lock.json and the installed production packages. TK Prompt Canvas code is MIT. Reviewed MIT WD14 preprocessing and static DSH connection code are adapted from TK Dataset Studio commit 461f9fb4d0f096e9a1538e74d610f7b53ef2b63d, copyright (c) 2026 TK Dataset Studio contributors; tagger preprocessing also credits (c) 2024 pythongosssss. See TK-Dataset-Studio-MIT.txt. No ComfyUI or Toolkit GPL source is copied or bundled; their existing local HTTP services are reused.

| Package | Installed version | Declared license |
| --- | --- | --- |
| @emnapi/runtime | 1.11.3 | MIT |
| @img/colour | 1.1.0 | MIT |
| @img/sharp-wasm32 | 0.35.5 | Apache-2.0 AND LGPL-3.0-or-later AND MIT |
| @img/sharp-win32-x64 | 0.35.5 | Apache-2.0 AND LGPL-3.0-or-later |
| @types/react | 19.3.0 | MIT |
| @types/react-reconciler | 0.28.9 | MIT |
| @types/react-reconciler | 0.34.0 | MIT |
| csstype | 3.2.3 | MIT |
| detect-libc | 2.1.2 | Apache-2.0 |
| framer-motion | 14.9.0 | MIT |
| its-fine | 2.1.1 | MIT |
| konva | 10.9.1 | MIT |
| lucide-react | 1.66.0 | ISC |
| motion | 14.9.0 | MIT |
| motion-dom | 14.9.0 | MIT |
| motion-utils | 14.7.0 | MIT |
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| react-konva | 19.3.2 | MIT |
| react-reconciler | 0.34.0 | MIT |
| scheduler | 0.28.0 | MIT |
| semver | 7.8.6 | ISC |
| sharp | 0.35.5 | Apache-2.0 |
| tslib | 2.9.1 | 0BSD |
| zod | 4.6.7 | MIT |
| zustand | 5.0.16 | MIT |

Original license texts are in resources/licenses in the packaged app, and licenses in this source project. Electron 45.2.1 ships its own LICENSE and LICENSES.chromium.html.

Sharp's Windows native bundle @img/sharp-win32-x64 0.35.5 includes libvips 8.18.7 and other native libraries under Apache-2.0 AND LGPL-3.0-or-later and the other terms documented in sharp-win32-x64-licensing.md. The unmodified native libraries are shipped as replaceable DLLs under resources/app.asar.unpacked/node_modules/@img/sharp-win32-x64/lib. LGPL/GPL v3 text and the exact component version inventory are included. There are no application restrictions on modification or reverse engineering for debugging modifications to these libraries.

Upstream source and build recipes: https://github.com/lovell/sharp/tree/v0.35.5 and https://github.com/lovell/sharp-libvips ; libvips source: https://github.com/libvips/libvips/tree/v8.18.7 . Consult the native bundle's licensing inventory when redistributing.

MOSS compiler: shared/moss/vendor adapts the Apache-2.0 community TypeScript compiler at a67b5af7cfcae93fe54675f570af3aa4cd0c7784, itself a port of OpenMOSS/MOSS-Image compile_prompt.py at 1961ca3d111b828e65278656cde0c8f94484f4dd. The pinned Python file under tests/reference is a differential test oracle. The unmodified official SKILL.md, references/layout.md and scripts/compile_prompt.py are distributed under resources/skills/moss-image-prompt-enhancer with their Apache-2.0 LICENSE and upstream.json revision/SHA-256 manifest. Application processing presets and local reference rules are separate from these official files. Attribution headers and MOSS-layout-editor-Apache-2.0.txt are included. Sources: https://github.com/moss-image-community/moss-image-layout-editor and https://github.com/OpenMOSS/MOSS-Image .

The independently copied CPython 3.12.10 AMD64 runtime retains the full PSF license in Python-3.12.10-LICENSE.txt. Its site-packages were installed fresh with the explicit proxy; wheel licenses and exact installed versions follow. No old site-packages, models, secrets or user databases are bundled.

| Python package | Installed version | Notices |
| --- | --- | --- |
| PyYAML | 6.0.3 | Included wheel metadata and license texts |
| anyio | 4.16.0 | Included wheel metadata and license texts |
| certifi | 2026.10.23 | Included wheel metadata and license texts |
| coloredlogs | 15.0.1 | Included wheel metadata and license texts |
| flatbuffers | 25.12.19 | Included wheel metadata and license texts |
| h11 | 0.16.0 | Included wheel metadata and license texts |
| httpcore | 1.0.9 | Included wheel metadata and license texts |
| httpx | 0.28.1 | Included wheel metadata and license texts |
| humanfriendly | 10.0 | Included wheel metadata and license texts |
| idna | 3.20 | Included wheel metadata and license texts |
| mpmath | 1.3.0 | Included wheel metadata and license texts |
| numpy | 2.3.4 | Included wheel metadata and license texts |
| onnxruntime | 1.23.2 | Included wheel metadata and license texts |
| packaging | 26.3 | Included wheel metadata and license texts |
| pillow | 12.0.0 | Included wheel metadata and license texts |
| protobuf | 7.36.2 | Included wheel metadata and license texts |
| pyreadline3 | 3.5.6 | Included wheel metadata and license texts |
| python-dotenv | 1.2.1 | Included wheel metadata and license texts |
| sympy | 1.14.0 | Included wheel metadata and license texts |
| typing_extensions | 4.16.0 | Included wheel metadata and license texts |

All versions above are installed artifacts, not assumptions about other machines.

# Object artwork bundled with TK Prompt Canvas

Version 0.8 includes 1,281 distinct original PNG images in six packs and 27 categories. Existing starter keys and image bytes are preserved. The 1,265 additional files have SHA-256, native dimensions and source records in `objects/sources.lock.json`; `objects/catalog.json` lists the packs. No artwork is generated, repainted or upscaled. These are PNG preview renders: 415 have visible bounds below 128 pixels and are intended as composition props, not high-resolution photorealistic cutouts.

- **Microsoft Corporation, Fluent UI Emoji**: 812 additional 3D images from the official repository at commit `1ffb34c752ecf5d402f04cfb4b392c77f57c54bc`, MIT. Notice: `objects/fluent/LICENSE.txt`. Chinese object names/keywords use Unicode CLDR release 48, commit `acd6d88ae493633240e19a87a721076a8a75c310`, Unicode-3.0; notice: `objects/fluent/Unicode-LICENSE.txt`.
- **Kenney**: Food Kit 2.0 (198), Furniture Kit 2.0 (117), Nature Kit 2.1 (79), Space Kit (59), original model preview PNGs from the creator's official public downloads, CC0-1.0. The archive license notices are retained inside each `objects/kenney-*` pack. The downloaded archives' versions take precedence over stale website headings. Download pages and exact archive hashes are locked in `objects/sources.lock.json`.

Reproduction metadata is in `scripts/object-library-sources.json`. The acquisition script defaults to a dry run, uses the explicit Clash proxy and refuses to replace different existing bytes. Kenney ZIP archives must already be in `.cache/object-expansion`; the reviewed download used the official page's signed download-link flow, not third-party mirrors. `npm run test:objects` decodes every PNG and checks source hashes, visible alpha bounds, crops and licensing.

The starter library contains 16 original transparent PNGs. Images are copied byte for byte; authored names, tags, English captions, preferred canvas sizes and non-destructive alpha crops are TK Prompt Canvas metadata. Artwork licenses do not automatically apply to third-party libraries connected by the user.

- **Kenney, Furniture Pack 1.0**: 10 isometric PNGs from the creator's [Furniture Kit submission](https://opengameart.org/content/furniture-kit). The downloaded archive's `License.txt` declares **CC0-1.0**. Archive SHA-256: `68afa4e6dc8a53942379fb47f1e84ec735d46b77bb1c1ceb968e245693dde067`. The original notice is preserved at `objects/starter/Kenney-LICENSE.txt`.
- **Microsoft Corporation, Fluent UI Emoji**: 6 original 3D PNGs from the [official repository](https://github.com/microsoft/fluentui-emoji) at commit `1ffb34c752ecf5d402f04cfb4b392c77f57c54bc`, under **MIT**. Copyright (c) Microsoft Corporation. The complete notice is preserved at `objects/starter/Microsoft-LICENSE.txt`.

Exact image digests and source filenames are recorded in `objects/starter/sources.json`. Both original notices ship beside the manifest and in the packaged `resources/objects/starter` directory. No 3D engine, model conversion or asset website API is bundled.
