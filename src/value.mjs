// V0 兼容入口：server 和扩展沿用原有的 9 个具名导出，金额与明细统一由 M2 计算。
export {
  SOCIAL_RATES,
  FUND_RATE,
  TAX_THRESHOLD,
  COMMUTE_MODES,
  computeInsurance,
  computeTax,
  computeCommute,
  buildBreakdown,
  computeValueCard,
} from "./modules/value/calculator.js";
