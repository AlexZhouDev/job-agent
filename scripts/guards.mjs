import { printGuardResults, runGuards } from "../src/core/guards/index.js";

const report = await runGuards();
printGuardResults(report);
if (report.failed > 0) process.exitCode = 1;
