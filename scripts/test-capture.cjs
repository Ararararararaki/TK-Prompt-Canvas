// Electron 45 native capture renders hidden packaged windows without showing them.
// Keep test screenshots independent of CDP's first-visible-frame requirement.
// 决策依据是窗口真实的可见性，而不是环境变量：脚本自身的 process.env 与
// 被启动应用的 env 是两份，靠 env 判断会在打包场景下退回 page.screenshot 并超时。
const fs = require("node:fs/promises");
module.exports = async function screenshot(app, page, options = {}) {
  let handle;
  try {
    handle = await app.browserWindow(page);
  } catch {
    return page.screenshot(options);
  }
  try {
    const hidden = await handle.evaluate(
      (window) => !window.isVisible() && !window.isFocusable(),
    );
    if (!hidden) return await page.screenshot(options);
    const encoded = await handle.evaluate(async (window, clip) => {
      if (window.isVisible() || window.isFocused() || window.isFocusable())
        throw Error("Background test window must stay hidden and unfocusable");
      const captureOptions = {
        stayHidden: true,
        stayAwake: true,
      };
      // The first capture wakes the hidden compositor; allow its next paint to
      // reflect React's current DOM before saving the second frame.
      await window.capturePage(clip, captureOptions);
      await new Promise((resolve) => setTimeout(resolve, 120));
      const image = await window.capturePage(clip, captureOptions);
      if (image.isEmpty())
        throw Error("Hidden capture produced an empty image");
      if (window.isVisible() || window.isFocused())
        throw Error("Capture changed background window visibility or focus");
      return image.toPNG().toString("base64");
    }, options.clip);
    const bytes = Buffer.from(encoded, "base64");
    if (options.path) await fs.writeFile(options.path, bytes);
    return bytes;
  } finally {
    await handle.dispose();
  }
};
