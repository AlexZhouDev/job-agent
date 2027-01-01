import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// 单文件可从 file:// 打开。仅使用计算器内置的公开默认值，绝不嵌入开发机环境。
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL("./page.js", import.meta.url))],
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  target: "es2022",
  define: { "process.env": "{}" },
  charset: "utf8",
  minify: true,
});
const template = await readFile(new URL("./page.html", import.meta.url), "utf8");
const marker = "<!-- offers-script -->";
if (!template.includes(marker)) throw new Error("找不到离线页面脚本插入点");
const html = template.replace(marker, () => `<script>${outputFiles[0].text}</script>`);
const dist = new URL("../../dist/", import.meta.url);
await mkdir(dist, { recursive: true });
await writeFile(new URL("offers.html", dist), html);
console.log(`已生成 dist/offers.html (${Buffer.byteLength(html)} bytes)`);
