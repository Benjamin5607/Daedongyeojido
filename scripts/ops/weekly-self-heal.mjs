#!/usr/bin/env node
/**
 * Weekly health review + allowlisted self-repair.
 *
 * Usage:
 *   node scripts/ops/weekly-self-heal.mjs
 *   node scripts/ops/weekly-self-heal.mjs --skip-network
 *   node scripts/ops/weekly-self-heal.mjs --skip-ai
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectHealth } from "./collect-health.mjs";
import { reviewHealth, ruleBasedPlan } from "./nvidia-review.mjs";
import { applyRepairs } from "./apply-repairs.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const HEALTH_DIR = path.join(ROOT, "docs/ops/health");

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function writeMarkdown(file, result) {
  const lines = [
    `# Weekly health review`,
    ``,
    `- Generated: ${result.finishedAt}`,
    `- Status before: **${result.before.status}**`,
    `- Status after: **${result.after.status}**`,
    `- Review source: ${result.plan.source}`,
    `- Applied: ${result.repairs.applied.join(", ") || "(none)"}`,
    ``,
    `## Summary`,
    ``,
    result.plan.summary,
    ``,
    `## Findings after repair`,
    ``,
  ];
  if (!result.after.findings.length) {
    lines.push("No remaining findings.");
  } else {
    for (const finding of result.after.findings) {
      lines.push(
        `- **${finding.severity}** \`${finding.id}\`: ${finding.summary}`
      );
    }
  }
  lines.push("", "## Production probes", "");
  for (const probe of result.after.probes) {
    lines.push(
      `- ${probe.ok ? "OK" : "FAIL"} ${probe.status} ${probe.url} (${probe.ms}ms, ${probe.bytes} bytes)`
    );
  }
  fs.writeFileSync(file, `${lines.join("\n")}\n`);
}

async function main() {
  const skipNetwork = process.argv.includes("--skip-network");
  const skipAi = process.argv.includes("--skip-ai");

  const before = await collectHealth();

  const plan = skipAi ? ruleBasedPlan(before) : await reviewHealth(before);
  writeJson(path.join(HEALTH_DIR, "plan.json"), plan);

  const repairs = await applyRepairs(plan.recommendedRepairs, before, {
    skipNetwork,
  });

  const after = await collectHealth();
  const result = {
    finishedAt: new Date().toISOString(),
    before,
    plan,
    repairs,
    after,
  };

  writeJson(path.join(HEALTH_DIR, "latest.json"), result);
  writeMarkdown(path.join(HEALTH_DIR, "latest.md"), result);

  console.log(
    `[weekly-self-heal] ${before.status} → ${after.status}; applied=${repairs.applied.join(",") || "none"}`
  );

  if (after.status === "critical" || repairs.failed.length) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
