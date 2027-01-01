// 独立于常规测试：使用本机 Chrome 的临时配置，浏览器在加载本地产物前即断网。
import assert from "node:assert/strict";
import puppeteer from "puppeteer-core";

const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
assert.ok(executablePath, "请将 PUPPETEER_EXECUTABLE_PATH 设为 Chrome 或 Chromium 的可执行文件路径");
const browser = await puppeteer.launch({ executablePath, headless: true, args: process.argv.slice(2) });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", req => { if (!req.url().startsWith("file:")) errors.push(req.url()); });
  await page.setOfflineMode(true);
  const url = new URL("../../dist/offers.html", import.meta.url).href;
  const text = selector => page.$eval(selector, el => el.textContent);
  const set = (id, value) => page.$eval(`#${id}`, (el, value) => {
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);

  for (const width of [320, 390, 1024]) {
    await page.setViewport({ width, height: 840, isMobile: width < 780 });
    await page.goto(url);
    assert.equal(await text("#gap"), "¥268.61");
    assert.equal(await text("#A-balance"), "¥8,020.36");
    assert.equal(await text("#B-balance"), "¥7,751.75");
    assert.match(await text("#lead"), /A 每月多剩/);
    await page.click("#advanced summary");
    assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true);
  }

  await set("A-oneWayKm", "");
  assert.equal(await text("#A-balance"), "—");
  assert.equal(await text("#gap"), "待补充");
  assert.equal(await text("#rows .total td"), "8,045");
  await set("A-commuteMode", "none");
  assert.equal(await text("#A-balance"), "¥8,045");
  await set("A-specialDeduct", 1000);
  assert.equal(await text("#A-balance"), "¥8,085.5");
  assert.match(await text("#audit"), /1000.00专项附加扣除/);
  await set("A-fundRate", 0.1);
  assert.equal(await text("#A-balance"), "¥7,891.5");
  await set("A-socialBase", 30000);
  assert.match(await text("#audit"), /基数24000.00/);
  await set("B-workdays", 1.5);
  assert.equal(await text("#gap"), "待补充");
  await page.click("#reset");
  assert.equal(await text("#gap"), "¥268.61");
  await set("B-grossMonthly", 10000);
  await set("B-commuteMode", "ebyke");
  await set("B-oneWayKm", 3);
  assert.equal(await text("#gap"), "¥0");
  await set("B-oneWayKm", 1);
  assert.match(await text("#lead"), /B 每月多剩/);
  await set("A-grossMonthly", -1);
  assert.equal(await text("#gap"), "待补充");
  await page.reload();
  assert.equal(await text("#gap"), "¥268.61");
  assert.deepEqual(errors, []);
  console.log("离线对比页通过：3 种宽度、输入校验、扣除与费率、平局与反超、复原和重载；无外部请求。");
} finally {
  await browser.close();
}
