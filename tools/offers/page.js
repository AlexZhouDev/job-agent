import { computeValueCard, COMMUTE_MODES, SOCIAL_RATES, FUND_RATE, TAX_THRESHOLD } from "../../src/modules/value/calculator.js";

const $ = id => document.getElementById(id);
const sides = ["A", "B"];
const fmt = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const money = n => Number.isFinite(n) ? fmt.format(n) : "—";
const percent = n => `${money(n * 100)}%`;
const demo = {
  A: { grossMonthly: 10000, commuteMode: "ebyke", oneWayKm: 3, workdays: 22 },
  B: { grossMonthly: 10500, commuteMode: "drive", oneWayKm: 25, workdays: 22 },
};
const modes = Object.entries(COMMUTE_MODES).map(([key, mode]) => [key,
  key === "none" ? "无通勤" : mode.label.split("/")[0]]);
const rates = [["", `默认 ${percent(FUND_RATE)}`], ...Array.from({ length: 8 }, (_, i) => [(5 + i) / 100, `${5 + i}%`])];
const fields = [
  { key: "grossMonthly", label: "税前月薪", unit: "元", min: 1, max: 999999, required: true },
  { key: "commuteMode", label: "通勤方式", options: modes },
  { key: "oneWayKm", label: "单程距离", unit: "公里", min: 0.01, max: 500, required: true },
  { key: "workdays", label: "出勤天数", unit: "天 / 月", min: 1, max: 31, step: 1, required: true },
  { key: "fundRate", label: "公积金", unit: "个人比例", options: rates },
  { key: "socialBase", label: "缴费基数", unit: "元 / 月", min: 1, max: 999999, placeholder: "跟随月薪" },
  { key: "specialDeduct", label: "专项附加", unit: "扣除 · 元 / 月", min: 0, max: 999999, placeholder: "不扣除" },
];

// 用同一份字段定义生成两列，复原时使用表单的原生默认值。
for (const [index, field] of fields.entries()) {
  const row = document.createElement("div");
  row.className = "row";
  const title = document.createElement("span");
  title.textContent = field.label;
  if (field.unit) {
    const unit = document.createElement("small");
    unit.textContent = field.unit;
    title.append(unit);
  }
  row.append(title);
  for (const side of sides) {
    const initial = demo[side][field.key] ?? "";
    const el = document.createElement(field.options ? "select" : "input");
    el.id = `${side}-${field.key}`;
    el.setAttribute("aria-label", `岗位 ${side} ${field.label} ${field.unit ?? ""}`.trim());
    if (field.options) {
      for (const [value, text] of field.options) el.add(new Option(text, value, initial === value, initial === value));
    } else {
      Object.assign(el, { type: "number", inputMode: field.step ? "numeric" : "decimal", min: field.min, max: field.max,
        step: field.step ?? 0.01, required: !!field.required, placeholder: field.placeholder ?? "必填", defaultValue: initial });
    }
    row.append(el);
  }
  $(index < 3 ? "basics" : "more").append(row);
}

$("policy").textContent = `示例个人费率：养老 ${percent(SOCIAL_RATES.pension)}、医疗 ${percent(SOCIAL_RATES.medical)}、失业 ${percent(SOCIAL_RATES.unemployment)}、公积金默认 ${percent(FUND_RATE)}。个税每月先减除 ${money(TAX_THRESHOLD)} 元。`;

function calculate(side, issues) {
  const args = {};
  let salaryValid = true;
  const noTrip = $(`${side}-commuteMode`).value === "none";
  for (const field of fields) {
    const el = $(`${side}-${field.key}`);
    if (field.key === "oneWayKm" || field.key === "workdays") {
      if (noTrip && !el.disabled) {
        el.dataset.previous = el.value;
        el.value = "";
      } else if (!noTrip && el.disabled) {
        el.value = el.dataset.previous;
      }
      el.disabled = noTrip;
      el.placeholder = noTrip ? "无需填写" : "必填";
    }
    const invalid = !el.disabled && !el.validity.valid;
    el.setAttribute("aria-invalid", String(invalid));
    if (invalid) {
      const range = `${field.min}～${field.max}`;
      issues.push(`${side} 的${field.label}请填${range}${field.step === 1 ? "之间的整数" : "，最多两位小数"}。`);
      if (field.key !== "oneWayKm" && field.key !== "workdays") salaryValid = false;
    }
    if (!invalid && !el.disabled && el.value !== "") args[field.key] = el.value;
  }
  if (!salaryValid) return null;
  // 缺出勤天数时也不能按计算器默认天数偷偷补算；无通勤则固定为零距离。
  if (noTrip) args.oneWayKm = 0;
  else if (args.workdays == null) delete args.oneWayKm;
  const card = computeValueCard(args);
  return card.ok ? card : null;
}

// 金额来自计算器；缺距离时旧 API 的 disposable 仍是未扣通勤的到手值，不能用来排名。
const balance = c => c?.commute.monthly == null ? null : c.disposable;
const ledger = [
  ["税前月薪", c => c.gross],
  ["个人五险一金", c => c.insurance.total],
  ["其中公积金", c => c.insurance.housing],
  ["个税", c => c.tax.tax],
  ["月到手", c => c.net, "total"],
  ["通勤费", c => c.commute.monthly],
  ["月可支配", balance, "total"],
];
function showBill(cards) {
  $("rows").replaceChildren();
  for (const [label, getAmount, cls] of ledger) {
    const row = $("rows").insertRow();
    row.className = cls ?? "";
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = label;
    row.append(th);
    for (const card of cards) row.insertCell().textContent = card ? money(getAmount(card)) : "—";
  }
  $("audit").replaceChildren();
  cards.forEach((card, index) => {
    const title = document.createElement("b");
    title.textContent = `岗位 ${sides[index]}`;
    $("audit").append(title);
    if (!card) return $("audit").append(" · 请补全有效输入", document.createElement("p"));
    for (const item of card.breakdown.slice(1)) {
      if (item.label.trim() === "其中") continue;
      const line = document.createElement("p");
      const isCost = ["五险一金（个人）", "个税", "通勤费"].includes(item.label);
      const amount = isCost ? item.value.replace(/^-/, "") : item.value;
      line.textContent = item.label === "月可支配" && balance(card) == null ? "通勤费待确认，暂不比较。" :
        `${item.label}：${item.formula} = ${amount} 元`;
      $("audit").append(line);
    }
  });
}

// 先按分相减，避免浮点尾数将平局判为领先。
const cents = n => Math.round(n * 100);
function describe([a, b]) {
  if (balance(a) == null || balance(b) == null) {
    return ["月可支配对比", "待补充", "请检查下方标出的条件，未知的支出不会当作零元。"];
  }
  const delta = cents(a.disposable) - cents(b.disposable);
  const net = cents(a.net) - cents(b.net);
  const cost = cents(a.commute.monthly) - cents(b.commute.monthly);
  const who = diff => diff > 0 ? "A" : "B";
  const amount = diff => money(Math.abs(diff) / 100);
  const netText = net ? `${who(net)} 到手多 ${amount(net)} 元` : "两份到手相同";
  const subject = net && who(net) === who(cost) ? "但" : `${who(cost)} `;
  const costText = cost ? `${subject}通勤多花 ${amount(cost)} 元` : "通勤费相同";
  return [delta ? `扣除通勤后，${who(delta)} 每月多剩` : "扣除通勤后，两份每月相差",
    `¥${amount(delta)}`, `${netText}，${costText}。`, delta ? who(delta) : ""];
}

function render() {
  const issues = [];
  const cards = sides.map(side => calculate(side, issues));
  $("issues").textContent = issues.join(" ");
  const [lead, gap, reason, winner] = describe(cards);
  $("lead").textContent = lead;
  $("gap").textContent = gap;
  $("reason").textContent = reason;
  const result = $("lead").parentElement;
  result.dataset.winner = winner ?? "";
  result.toggleAttribute("data-long", gap.length >= 9);
  cards.forEach((card, i) => {
    const value = balance(card);
    $(`${sides[i]}-balance`).textContent = value == null ? "—" : `¥${money(value)}`;
  });
  showBill(cards);
}

$("editor").addEventListener("submit", event => event.preventDefault());
$("editor").addEventListener("input", render);
$("reset").addEventListener("click", () => {
  for (const el of $("editor").elements) el.disabled = false;
  $("editor").reset();
  render();
});
render();
