// 在内存里模拟扩展侧栏的保存、轮询和服务响应；不打开浏览器、不访问平台。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { setImmediate as flush } from "node:timers/promises";
import { computeValueCard } from "../../../src/value.mjs";

function element() {
  const classes = new Set();
  return {
    classList: {
      add: name => classes.add(name), remove: name => classes.delete(name),
      toggle: (name, on) => on ? classes.add(name) : classes.delete(name),
      contains: name => classes.has(name),
    },
    get valueAsNumber() { return Number(this.value); },
    addEventListener(event, fn) { this[event] = fn; },
    closest() { return this; }, reportValidity() { return true; },
    append() {}, appendChild() {}, replaceChildren() { this.innerHTML = ""; },
  };
}

const source = await readFile(new URL("../../../extension/panel.js", import.meta.url), "utf8");
const saved = { commuteMode: "metro", oneWayKm: 10 };
const nodes = {};
const get = id => nodes[id] ??= element();
let poll, payload, pending;
let visible = true;
const chrome = {
  storage: { local: { get: async () => saved, set: async data => Object.assign(saved, data) } },
  tabs: {
    query: async () => visible ? [{ id: 1, url: "https://www.zhipin.com/" }] : [],
    sendMessage: async () => ({ ok: true, pageText: "示例岗位", href: "" }),
  },
};
async function save(km, mode = "metro") {
  get("set-commute-mode").value = mode;
  get("set-commute-km").value = km;
  await get("set-save").click();
  await flush();
}
async function load() {
  await runInNewContext(source, {
    document: { getElementById: get, createElement: element, visibilityState: "visible" }, chrome,
    clearInterval() {}, setInterval(fn) { poll = fn; return 1; },
    async fetch(url, options) {
      payload = JSON.parse(options.body);
      const value = computeValueCard({ ...payload, grossMonthly: 10000 });
      if (pending) await pending;
      return { ok: true, json: async () => ({ jobTitle: "示例岗位", suggestions: [], value }) };
    },
  });
  await flush();
}

await load();
assert.equal(get("vc-disposable").textContent, "7737.00");
await save("");
assert.equal(saved.oneWayKm, null);
assert.equal(payload.oneWayKm, null);
assert.equal(get("vc-net").textContent, "8045.00");
assert.equal(get("vc-disposable").textContent, "待确认");
await load();
assert.equal(get("set-commute-km").value, "");
assert.equal(payload.oneWayKm, null);
await save("", "none");
assert.equal(payload.oneWayKm, 0);
assert.equal(get("vc-disposable").textContent, "8045.00");

// 旧请求等待期间保存新距离。旧响应不得覆盖新设置，也不必再等一次定时器。
let release;
pending = new Promise(resolve => { release = resolve; });
poll();
await flush();
await save("10");
pending = null;
release();
await flush();
assert.equal(payload.oneWayKm, 10);
assert.equal(get("vc-disposable").textContent, "7737.00");
visible = false;
get("suggestions").innerHTML = "上一岗位";
poll();
await flush();
assert.equal(get("suggestions").innerHTML, "");
for (const id of ["manual", "job-bar", "value-card"]) assert.ok(get(id).classList.contains("hidden"), id);
console.log("扩展侧栏通过：清空与重载、真实零费用、设置变更后的旧响应、关闭页面后清除旧信息。");
