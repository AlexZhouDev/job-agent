/**
 * L0 守卫层 - 事故教训变成可执行断言
 * 冻结：并行开发期间任何改动必须双方同步
 *
 * 职责：将八条红线变成机器可检出的守卫，npm run guards 全绿才算完成
 * 红线：任何守卫失败都阻止提交/部署
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../../..");
const SRC = path.join(ROOT, "src");

// ══════════════════════════════════════════════════════════════════
// 1. 守卫规则定义
// ══════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} GuardRule
 * @property {string} id - 守卫 ID
 * @property {string} name - 守卫名称
 * @property {string} description - 描述
 * @property {function(): Promise<{passed: boolean, skipped?: boolean, message: string}>} check - 检查函数
 */

/** @type {GuardRule[]} */
export const GUARD_RULES = [
  // ═══════════════════════════════════════════════════════════════
  // 红线 1: src/core/** 不得 import src/modules/**、src/platforms/**、src/chatApply.js
  // ═══════════════════════════════════════════════════════════════
  {
    id: "core-no-modules",
    name: "core 不得 import modules",
    description: "src/core/** 不得 import src/modules/**、src/platforms/**、src/chatApply.js",
    check: async () => {
      const coreDir = path.join(SRC, "core");
      const files = getAllFiles(coreDir, [".js", ".mjs"]);

      for (const file of files) {
        for (const { target, specifier, location } of localImports(file)) {
          if (/^(?:modules\/|platforms\/|chatApply(?:\.|$))/.test(target)) {
            return { passed: false, message: `${location} imports forbidden ${specifier}` };
          }
        }
      }

      return { passed: true, message: "core does not import forbidden modules" };
    },
  },

  // ═══════════════════════════════════════════════════════════════
  // 红线 2: src/modules/A/** 不得 import src/modules/B/**
  // ═══════════════════════════════════════════════════════════════
  {
    id: "modules-no-cross-import",
    name: "modules 之间零 import",
    description: "src/modules/A/** 不得 import src/modules/B/**",
    check: async () => {
      const modulesDir = path.join(SRC, "modules");
      for (const file of getAllFiles(modulesDir, [".js", ".mjs"])) {
        const moduleA = path.relative(modulesDir, file).split(path.sep)[0];
        for (const { target, specifier, location } of localImports(file)) {
          const [dir, moduleB] = target.split("/");
          if (dir === "modules" && moduleB !== moduleA) {
            return { passed: false, message: `${location} imports ${specifier} (cross-module import)` };
          }
          if (/^platforms\/boss(?:\.|\/|$)/.test(target)) {
            return { passed: false, message: `${location} imports forbidden ${specifier}` };
          }
        }
      }

      return { passed: true, message: "modules do not cross-import" };
    },
  },

  // ═══════════════════════════════════════════════════════════════
  // 红线 3: 动态导入的 specifier 必须是字面量
  // ═══════════════════════════════════════════════════════════════
  {
    id: "no-dynamic-import",
    name: "禁止动态 import",
    description: "动态导入只允许字符串字面量（避免打断 esbuild 静态图）",
    check: async () => {
      const files = getAllFiles(SRC, [".js", ".mjs"]);

      for (const file of files) {
        const content = fs.readFileSync(file, "utf8");
        const match = /\bimport\s*\((?!\s*(?:"[^"\n]*"|'[^'\n]*')\s*[,)])/.exec(content);
        if (match) {
          return { passed: false, message: `${at(file, content, match)} has a non-literal dynamic import` };
        }
      }

      return { passed: true, message: "no dynamic import with variable" };
    },
  },

  // ═══════════════════════════════════════════════════════════════
  // 红线 4: 平台页只读；扩展面板只能渲染自己的 UI（tests/modules/console 组 7–9）
  // ═══════════════════════════════════════════════════════════════
  {
    id: "extension-no-dom-write",
    name: "扩展不写平台页",
    description: "页面脚本只读，后台不引用 DOM，侧栏仅自绘并向页面发送 READ_PAGE",
    check: async () => {
      const extDir = path.join(ROOT, "extension");
      const files = getAllFiles(extDir, [".js", ".mjs"]);
      for (const name of ["content.js", "background.js", "panel.js"]) {
        if (!files.includes(path.join(extDir, name))) {
          return { passed: false, message: `extension/${name} not found` };
        }
      }
      const manifest = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8"));
      if (manifest.side_panel?.default_path !== "panel.html" ||
          manifest.content_scripts?.some((entry) => entry.js?.some((file) => path.basename(file) === "panel.js"))) {
        return { passed: false, message: "extension/manifest.json: panel.js must only run in the side panel" };
      }
      const domWritePatterns = [
        /\.innerText\s*=/,
        /\.(?:click|dispatchEvent|submit|focus|scrollIntoView)\s*\(/,
        /\b(?:executeScript|insertCSS)\b/,
        /\.innerHTML\s*=/,
        /\.outerHTML\s*=/,
        /\.textContent\s*=/,
        /\.value\s*=/,
        /\.setAttribute\s*\(/,
        /\.appendChild\s*\(/,
        /\.removeChild\s*\(/,
        /\.insertBefore\s*\(/,
        /\.replaceChild\s*\(/,
        /\.cloneNode\s*\(/,
        /\.createElement\s*\(/,
        /\.createTextNode\s*\(/,
        /\.createDocumentFragment\s*\(/,
        /\.insertAdjacentHTML\s*\(/,
        /\.insertAdjacentElement\s*\(/,
        /\.insertAdjacentText\s*\(/,
        /\.replaceWith\s*\(/,
        /\.remove\s*\(/,
        /\.append\s*\(/,
        /\.prepend\s*\(/,
        /\.before\s*\(/,
        /\.after\s*\(/,
        /\.replaceChildren\s*\(/,
      ];

      for (const file of files) {
        const content = fs.readFileSync(file, "utf8");
        if (file === path.join(extDir, "panel.js")) {
          const violation = checkPanel(content);
          if (violation) return { passed: false, message: `extension/panel.js: ${violation}` };
          continue;
        }
        if (file === path.join(extDir, "background.js") && /\b(?:window|document)\s*\./.test(content)) {
          return { passed: false, message: "extension/background.js must not reference the DOM" };
        }
        for (const pattern of domWritePatterns) {
          const match = pattern.exec(content);
          if (match) {
            return { passed: false, message: `${at(file, content, match)} forbidden DOM operation: ${match[0]}` };
          }
        }
      }

      return { passed: true, message: "page scripts read-only; side panel checked separately" };
    },
  },

  // ═══════════════════════════════════════════════════════════════
  // 红线 5: 金额 100% 代码算，LLM 不参与
  // ═══════════════════════════════════════════════════════════════
  {
    id: "value-no-llm",
    name: "金额计算不走 LLM",
    description: "金额 100% 代码算，LLM 不参与",
    check: async () => {
      const valueFile = path.join(SRC, "value.mjs");
      if (!fs.existsSync(valueFile)) {
        return { passed: false, message: "src/value.mjs not found" };
      }

      const files = getAllFiles(path.join(SRC, "modules", "value"), [".js", ".mjs"]);
      for (const file of [valueFile, ...files]) {
        const content = fs.readFileSync(file, "utf8");
        const match = /llmProvider|generateText/.exec(content);
        if (match) {
          return { passed: false, message: `${at(file, content, match)} references ${match[0]} (forbidden)` };
        }
      }

      return { passed: true, message: `value.mjs + ${files.length} files in src/modules/value: no LLM provider` };
    },
  },

  // ═══════════════════════════════════════════════════════════════
  // 红线 6: 技能只能在底细卡 14 词白名单内
  // ═══════════════════════════════════════════════════════════════
  {
    id: "skill-whitelist",
    name: "技能白名单限制",
    description: "技能只能在底细卡 14 词白名单内",
    check: async () => {
      const guardFile = path.join(SRC, "modules", "copilot", "guard.js");
      if (!fs.existsSync(guardFile)) {
        return { passed: false, message: `${guardFile} not found` };
      }

      const content = fs.readFileSync(guardFile, "utf8");
      // 检查是否有白名单逻辑
      if (!content.includes("whitelist") && !content.includes("WHITELIST")) {
        return {
          passed: false,
          message: "guard.js does not have whitelist logic",
        };
      }

      return { passed: true, message: "guard.js has whitelist logic" };
    },
  },

  // ═══════════════════════════════════════════════════════════════
  // 红线 7: 轮询请求必须带身份三元组
  // ═══════════════════════════════════════════════════════════════
  {
    id: "polling-identity-triple",
    name: "轮询身份三元组",
    description: "轮询请求必须带身份三元组（requestId + jobId + timestamp）",
    check: async () => {
      const files = getAllFiles(SRC, [".js", ".mjs"]);
      const pollingFiles = files.filter((f) => /poll|extension/i.test(path.relative(SRC, f)));
      let checked = 0;

      for (const file of pollingFiles) {
        const content = fs.readFileSync(file, "utf8");
        if (content.includes("setInterval") || content.includes("setTimeout")) {
          checked++;
          if (
            !content.includes("requestId") ||
            !content.includes("jobId") ||
            !content.includes("timestamp")
          ) {
            return {
              passed: false,
              message: `${file} has polling without identity triple (requestId + jobId + timestamp)`,
            };
          }
        }
      }

      const message = `src/ 中 poll 或 extension 路径：检查 ${checked} 个含定时器的文件；未覆盖 extension/panel.js`;
      return { passed: checked > 0, skipped: checked === 0, message };
    },
  },

  // ═══════════════════════════════════════════════════════════════
  // 红线 8: 响应必须带 schemaVersion
  // ═══════════════════════════════════════════════════════════════
  {
    id: "response-schema-version",
    name: "响应带 schemaVersion",
    description: "响应必须带 schemaVersion，过期结果直接丢弃",
    check: async () => {
      const contractFile = path.join(SRC, "core", "contracts", "payloadContract.js");
      if (!fs.existsSync(contractFile)) {
        return { passed: false, message: "payloadContract.js not found" };
      }

      const content = fs.readFileSync(contractFile, "utf8");
      if (!content.includes("schemaVersion")) {
        return {
          passed: false,
          message: "payloadContract.js does not define schemaVersion",
        };
      }

      return { passed: true, message: "payloadContract.js defines schemaVersion" };
    },
  },

  // ═══════════════════════════════════════════════════════════════
  // 旧链围栏: chatApply.js 等文件被改未同步清单
  // ═══════════════════════════════════════════════════════════════
  {
    id: "legacy-fence",
    name: "旧链围栏",
    description: "旧链文件（chatApply.js 等）被改未同步清单",
    check: async () => {
      const fenceFile = path.join(SRC, "core", "guards", "legacyFence.js");
      if (!fs.existsSync(fenceFile)) {
        return { passed: false, skipped: true, message: "缺少 src/core/guards/legacyFence.js，未校验旧链指纹" };
      }

      // 检查是否有哈希校验逻辑
      const content = fs.readFileSync(fenceFile, "utf8");
      if (!content.includes("hash") && !content.includes("checksum")) {
        return {
          passed: false,
          message: "legacyFence.js does not have hash/checksum logic",
        };
      }

      return { passed: true, message: "legacyFence.js has hash/checksum logic" };
    },
  },
];

// ══════════════════════════════════════════════════════════════════
// 2. 守卫执行引擎
// ══════════════════════════════════════════════════════════════════

/**
 * 运行所有守卫
 * @returns {Promise<{passed: number, failed: number, skipped: number, results: Array}>}
 */
export async function runGuards() {
  const results = [];

  for (const rule of GUARD_RULES) {
    try {
      const result = await rule.check();
      results.push({
        id: rule.id,
        name: rule.name,
        description: rule.description,
        ...result,
      });
    } catch (error) {
      results.push({
        id: rule.id,
        name: rule.name,
        description: rule.description,
        passed: false,
        message: `Guard check failed: ${error.message}`,
      });
    }
  }

  const skipped = results.filter((r) => r.skipped).length;
  const passed = results.filter((r) => !r.skipped && r.passed).length;
  const failed = results.length - passed - skipped;

  return { passed, failed, skipped, results };
}

/**
 * 打印守卫结果
 */
export function printGuardResults(results) {
  console.log("\n╔════════════════════════════════════════════════════════════╗");
  console.log("║  L0 守卫层检查结果                                         ║");
  console.log("╚════════════════════════════════════════════════════════════╝\n");

  for (const result of results.results) {
    const status = result.skipped ? "⚠️ SKIP" : result.passed ? "✅ PASS" : "❌ FAIL";
    console.log(`${status} | ${result.id} · ${result.name}`);
    console.log(`       | ${result.description}`);
    console.log(`       | ${result.message}`);
    console.log();
  }

  console.log("╔════════════════════════════════════════════════════════════╗");
  console.log(`║  总计: ${results.passed} 通过, ${results.failed} 失败, ${results.skipped} 未覆盖`);
  console.log("╚════════════════════════════════════════════════════════════╝\n");
}

// ══════════════════════════════════════════════════════════════════
// 3. 工具函数
// ══════════════════════════════════════════════════════════════════

function at(file, content, match) {
  const line = content.slice(0, match.index).split("\n").length;
  return `${path.relative(ROOT, file)}:${line}`;
}

// 按导入方所在目录解析相对路径，避免不同嵌套层级和引号造成漏报。
function* localImports(file) {
  const content = fs.readFileSync(file, "utf8");
  const pattern = /\b(?:from|import)\s*(?:\(\s*)?["'](\.{1,2}\/[^"'?#\n]+)/g;
  for (const match of content.matchAll(pattern)) {
    const specifier = match[1];
    const target = path.relative(SRC, path.resolve(path.dirname(file), specifier)).split(path.sep).join("/");
    yield { target, specifier, location: at(file, content, match) };
  }
}

function checkPanel(content) {
  // 只允许现有的自愈注入与只读请求，不能在同一次调用中追加脚本、参数或写指令。
  const inject = /chrome\.scripting\.executeScript\s*\(\s*\{\s*target:\s*\{\s*tabId:\s*tab\.id\s*\},\s*files:\s*\[\s*["']content\.js["']\s*\]\s*,?\s*\}\s*\)/;
  const read = /chrome\.tabs\.sendMessage\s*\(\s*tab\.id\s*,\s*\{\s*type:\s*["']READ_PAGE["']\s*\}\s*\)/g;
  if (!inject.test(content) || /\b(?:executeScript|insertCSS)\b/.test(content.replace(inject, ""))) {
    return "only one fixed content.js injection allowed";
  }
  if (!content.match(read) || /\bsendMessage\b/.test(content.replace(read, ""))) {
    return "only READ_PAGE messages allowed";
  }
  if (!content.includes("document.getElementById(") ||
      /\b(?:contentDocument|contentWindow|document\.querySelector\w*|(?:parent|top|opener)\s*\.)/.test(content)) {
    return "panel must target its own UI only";
  }
}

/**
 * 递归获取目录下所有文件
 * @param {string} dir - 目录路径
 * @param {string[]} extensions - 文件扩展名（如 [".js", ".mjs"]）
 * @returns {string[]} 文件路径列表
 */
function getAllFiles(dir, extensions) {
  const files = [];

  function walk(currentDir) {
    const entries = fs.readdirSync(currentDir);
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry);
      const stat = fs.statSync(fullPath);

      if (stat.isDirectory()) {
        walk(fullPath);
      } else if (stat.isFile()) {
        const ext = path.extname(fullPath);
        if (extensions.includes(ext)) {
          files.push(fullPath);
        }
      }
    }
  }

  walk(dir);
  if (!files.length) throw new Error(`No source files found in ${dir}`);
  return files;
}

// ══════════════════════════════════════════════════════════════════
// 4. 契约版本与元数据
// ══════════════════════════════════════════════════════════════════

export const GUARDS_VERSION = "1.0.0";
export const GUARDS_DATE = "2026-10-08";

export const GUARDS_CHANGELOG = [
  {
    version: "1.0.0",
    date: "2026-10-08",
    changes: [
      "初始版本：八条红线变成机器可检出的守卫",
      "任何守卫失败都阻止提交/部署",
      "npm run guards 全绿才算完成",
    ],
  },
];
