# TK Prompt Canvas

[中文](README.md) · [Windows x64 download](https://github.com/Ararararararaki/TK-Prompt-Canvas/releases/latest) · [Release notes](CHANGELOG.md) · [AI reference](llms.txt)

TK Prompt Canvas is a local-first Windows desktop app for turning reference images into editable prompts. Combine visual references and text cards, compare prompt history by image, and send the result to ComfyUI. The app uses Electron, React and Konva and is distributed under the [MIT license](LICENSE).

## From a reference image to a ComfyUI prompt

1. Open the puzzle workbench (拼图工作台). Drop a reference image into the main preview or start with a blank composition.
2. Add reusable cards for character, clothing, action, expression, background, lighting or composition. For example, replace the character while keeping the coat and pose. Alt-click an eye icon to isolate one card in its slot, then repeat to restore the previous selection.
3. Configure a vision language model under 设置 / 模型. Optional local WD14 tagging provides a first pass. Refine the result as a natural language caption or Danbooru tags, then edit or copy the prompt. Use Alt+H to compare previous versions.
4. To generate locally, connect ComfyUI. Open 生图参数 to choose a preset or read compatible MOSS generation settings from a PNG or ComfyUI history. Check the model, LoRAs, sampler and resolution before clicking 生图. Sampling previews require a compatible ComfyUI server.

## Other workflows

- **Prompt library and character cards** — reuse personal cards across projects or batch-swap references in existing groups.
- **Multi-source gallery** — search Danbooru tags with autocomplete, exclude unwanted tags and preview images on hover. Gallery access requires a compatible runtime or Toolkit service.
- **Spatial prompt editing** — crop reference regions and place objects on the scene canvas to compile MOSS Layout.
- **Automation** — see the [Agent and MCP interface](docs/agent-interface.md) for controlled access to canvas operations.

For a ComfyUI custom node pack with a LoRA manager and output gallery, see [TK Toolkit (formerly Anima Toolkit)](https://github.com/Ararararararaki/comfyui-anima-toolkit). Canvas runs as a separate desktop app.

## Install and update

Extract the entire portable ZIP into a writable folder and run **TK Prompt Canvas.exe**. No separate Python or Node.js installation is required. Model weights, API keys and ComfyUI are supplied separately. Local projects and personal cards are stored outside the application by default. A remote vision model receives the inputs you submit to that service.

Starting with v0.16.14, open **更新日志 / 检查更新** in the status bar, then select **一键更新并重启**. The updater uses the local HTTP proxy at `127.0.0.1:7890`, checks the ZIP against the GitHub release asset SHA-256 digest, saves your project and restarts. Let running tasks finish first. The previous application is backed up under `TK-Update-*/previous`. Earlier versions need one manual upgrade.
