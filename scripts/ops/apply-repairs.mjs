#!/usr/bin/env node
/**
 * Run allowlisted repair commands. Unknown IDs are ignored.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ALLOWED_REPAIRS } from "./nvidia-review.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: ROOT,
      stdio: "inherit",
      env: process.env,
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(" ")} exited ${code}`));
    });
  });
}

export async function applyRepairs(repairIds, health, options = {}) {
  const skipNetwork = Boolean(options.skipNetwork);
  const applied = [];
  const skipped = [];
  const failed = [];

  const unique = [...new Set(repairIds)].filter((id) =>
    ALLOWED_REPAIRS.includes(id)
  );

  for (const id of unique) {
    try {
      if (id === "normalize-places") {
        await run(process.execPath, ["scripts/normalize-places.js"]);
      } else if (id === "repair-labels") {
        await run(process.execPath, ["scripts/run-repair-labels.mjs"]);
      } else if (id === "attach-images") {
        if (skipNetwork) {
          skipped.push({ id, reason: "network repairs disabled" });
          continue;
        }
        await run("npm", ["run", "attach-images", "--", "--limit=20"]);
      } else if (id === "retry-reviews") {
        if (skipNetwork) {
          skipped.push({ id, reason: "network repairs disabled" });
          continue;
        }
        const slugs = health?.retry?.emptyReviewSlugs || [];
        if (!slugs.length) {
          skipped.push({ id, reason: "no empty review slugs" });
          continue;
        }
        await run("npm", [
          "run",
          "scrape-reviews",
          "--",
          `--slugs=${slugs.slice(0, 12).join(",")}`,
        ]);
      } else if (id === "refresh-map-links") {
        if (skipNetwork) {
          skipped.push({ id, reason: "network repairs disabled" });
          continue;
        }
        await run("npm", ["run", "build-map-links", "--", "--limit=20"]);
      }
      applied.push(id);
    } catch (error) {
      failed.push({
        id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { applied, skipped, failed };
}
