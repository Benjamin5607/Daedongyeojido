#!/usr/bin/env node
/**
 * Ask NVIDIA NIM to review the health snapshot and pick allowlisted repairs.
 * Falls back to deterministic rules when NVIDIA_API_KEY is missing or the call fails.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { nvidiaChatCompletion } = require("../../scraper/llmClient");

export const ALLOWED_REPAIRS = [
  "normalize-places",
  "repair-labels",
  "attach-images",
  "retry-reviews",
  "refresh-map-links",
];

function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = (fenced ? fenced[1] : text).trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("NVIDIA review did not return JSON");
  }
  return JSON.parse(raw.slice(start, end + 1));
}

export function ruleBasedPlan(health) {
  const repairs = [];
  const ids = new Set((health.findings || []).map((f) => f.id));
  if (ids.has("schema") || ids.has("image-dupes")) {
    repairs.push("normalize-places", "repair-labels");
  }
  if (ids.has("missing-images") || ids.has("image-dupes")) {
    repairs.push("attach-images");
  }
  if (ids.has("review-gaps")) repairs.push("retry-reviews");
  if (ids.has("map-gaps")) repairs.push("refresh-map-links");
  if (!repairs.includes("normalize-places")) repairs.push("normalize-places");
  if (!repairs.includes("repair-labels")) repairs.push("repair-labels");

  return {
    source: "rules",
    overall: health.status || "watch",
    summary:
      "Deterministic fallback plan from health findings. NVIDIA review was unavailable.",
    recommendedRepairs: [...new Set(repairs)],
    skip: [],
    notes: (health.findings || []).map((f) => `${f.severity}: ${f.summary}`),
  };
}

function sanitizePlan(plan, health) {
  const recommended = Array.isArray(plan.recommendedRepairs)
    ? plan.recommendedRepairs.filter((id) => ALLOWED_REPAIRS.includes(id))
    : [];
  const fallback = ruleBasedPlan(health);
  // Never drop a critical/high deterministic repair just because the model omitted it.
  for (const id of fallback.recommendedRepairs) {
    if (!recommended.includes(id) && id !== "repair-labels") recommended.push(id);
  }
  return {
    source: plan.source || "nvidia",
    overall: plan.overall || health.status,
    summary: String(plan.summary || fallback.summary).slice(0, 800),
    recommendedRepairs: [...new Set(recommended)],
    skip: Array.isArray(plan.skip) ? plan.skip.map(String).slice(0, 8) : [],
    notes: Array.isArray(plan.notes)
      ? plan.notes.map(String).slice(0, 12)
      : fallback.notes,
  };
}

export async function reviewHealth(health) {
  if (!process.env.NVIDIA_API_KEY) {
    return ruleBasedPlan(health);
  }

  const compact = {
    status: health.status,
    counts: health.counts,
    freshness: health.freshness,
    coverage: {
      topProvince: health.coverage?.topProvince,
      topShare: health.coverage?.topShare,
    },
    findings: health.findings,
    probes: (health.probes || []).map((p) => ({
      url: p.url,
      status: p.status,
      ok: p.ok,
    })),
  };

  try {
    const content = await nvidiaChatCompletion({
      system: [
        "You are the weekly operations reviewer for Daedongyeojido, a curated Korea travel directory.",
        "Return JSON only. Do not invent files, shell commands, or product features.",
        `Allowed repairs: ${ALLOWED_REPAIRS.join(", ")}.`,
        "Prefer data repairs that keep the static site serving. Never recommend deleting the catalog, adding accounts, or changing UI.",
        "JSON shape: {overall, summary, recommendedRepairs, skip, notes}",
      ].join(" "),
      user: `Review this health snapshot and choose repairs:\n${JSON.stringify(compact)}`,
      maxTokens: 900,
    });
    const parsed = extractJson(content);
    parsed.source = "nvidia";
    return sanitizePlan(parsed, health);
  } catch (error) {
    const fallback = ruleBasedPlan(health);
    fallback.notes = [
      `NVIDIA review failed: ${error instanceof Error ? error.message : String(error)}`,
      ...fallback.notes,
    ];
    return fallback;
  }
}

const isMain = process.argv[1]?.endsWith("nvidia-review.mjs");
if (isMain) {
  const health = JSON.parse(process.argv[2] || "{}");
  const plan = await reviewHealth(health);
  console.log(JSON.stringify(plan, null, 2));
}
