#!/usr/bin/env node
/**
 * Collect a weekly operations snapshot for Daedongyeojido.
 * Writes docs/ops/health/latest.json when --write is passed.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { indexPlaces, resolveKoreanName } from "./slug.mjs";

const require = createRequire(import.meta.url);
const { validatePlaceRecord, resolveNameText } = require("../../scraper/placeQuality");
const { validatePlaceImages } = require("../validate-place-images.js");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const DATA = path.join(ROOT, "src/data");
const SITE_URL = (
  process.env.SITE_URL || "https://daedongyeojido-nine.vercel.app"
).replace(/\/$/, "");

const ROUTES = [
  "/",
  "/planner",
  "/regions",
  "/search",
  "/themes/k-food",
  "/themes/sanhaeng",
  "/places/gwangjang-market-jongno",
];

function readJson(file, fallback) {
  const full = path.join(DATA, file);
  if (!fs.existsSync(full)) return fallback;
  return JSON.parse(fs.readFileSync(full, "utf8"));
}

function daysSince(iso) {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  return Math.floor((Date.now() - then) / 86_400_000);
}

async function probe(url) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
    const buf = await res.arrayBuffer();
    return {
      url,
      ok: res.ok,
      status: res.status,
      bytes: buf.byteLength,
      ms: Date.now() - started,
    };
  } catch (error) {
    return {
      url,
      ok: false,
      status: 0,
      bytes: 0,
      ms: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function schemaFailures(places) {
  const failures = [];
  for (let i = 0; i < places.length; i += 1) {
    const { ok, errors } = validatePlaceRecord(places[i]);
    if (!ok) {
      failures.push({
        index: i,
        name: resolveNameText(places[i]?.name),
        errors,
      });
    }
  }
  return failures;
}

export async function collectHealth() {
  const places = readJson("crawled_places.json", []);
  const reviews = readJson("place_reviews.json", {});
  const maps = readJson("place_map_links.json", {});
  const trends = readJson("travel_trends.json", {});
  const indexed = Array.isArray(places) ? indexPlaces(places) : [];

  const schema = Array.isArray(places) ? schemaFailures(places) : [
    { index: -1, name: "(file)", errors: ["crawled_places.json must be an array"] },
  ];

  let imageError = null;
  try {
    if (Array.isArray(places)) validatePlaceImages(places);
  } catch (error) {
    imageError = error instanceof Error ? error.message : String(error);
  }

  const missingImages = indexed
    .filter((p) => !p.imageUrl)
    .map((p) => ({ slug: p.slug, name: resolveKoreanName(p) }));

  const reviewErrors = [];
  const emptyReviews = [];
  const staleReviews = [];
  for (const place of indexed) {
    const entry = reviews[place.slug];
    if (!entry) {
      emptyReviews.push(place.slug);
      continue;
    }
    if (entry.error) {
      reviewErrors.push({ slug: place.slug, error: entry.error });
    }
    if (!entry.reviews?.length) emptyReviews.push(place.slug);
    const age = daysSince(entry.fetchedAt);
    if (age != null && age > 45) staleReviews.push({ slug: place.slug, ageDays: age });
  }

  const slugPriority = (slug) => {
    if (
      /gwangjang|gyeongbok|changdeok|myeongdong|namsan|bukchon|hongdae|itaewon|haeundae|seongsan|hallasan|n-seoul/.test(
        slug
      )
    ) {
      return 0;
    }
    if (/seoul|jongno|jung-|gangnam|mapo|yongsan|busan|jeju/.test(slug)) return 1;
    return 2;
  };
  emptyReviews.sort((a, b) => slugPriority(a) - slugPriority(b) || a.localeCompare(b));

  const unresolvedMaps = indexed
    .filter((place) => {
      const entry = maps[place.slug];
      return !entry?.googleUrl || entry.googleSource !== "place";
    })
    .map((p) => p.slug);

  const provinces = {};
  for (const place of indexed) {
    const key = place.region?.province || "(none)";
    provinces[key] = (provinces[key] || 0) + 1;
  }
  const provinceEntries = Object.entries(provinces).sort((a, b) => b[1] - a[1]);
  const topProvince = provinceEntries[0] || ["(none)", 0];
  const topShare = indexed.length ? topProvince[1] / indexed.length : 0;

  const probes = [];
  for (const route of ROUTES) {
    probes.push(await probe(`${SITE_URL}${route}`));
  }
  const siteDown = probes.filter((p) => !p.ok);

  const findings = [];
  if (siteDown.length) {
    findings.push({
      id: "site-down",
      severity: "critical",
      summary: `${siteDown.length} production route(s) failed`,
      detail: siteDown.map((p) => `${p.status} ${p.url}`).join("; "),
    });
  }
  if (schema.length) {
    findings.push({
      id: "schema",
      severity: "critical",
      summary: `${schema.length} place(s) failed schema checks`,
      detail: schema
        .slice(0, 8)
        .map((f) => `${f.name}: ${f.errors.join(", ")}`)
        .join(" | "),
    });
  }
  if (imageError) {
    findings.push({
      id: "image-dupes",
      severity: "critical",
      summary: "Place photo uniqueness check failed",
      detail: imageError,
    });
  }
  if (missingImages.length) {
    findings.push({
      id: "missing-images",
      severity: "high",
      summary: `${missingImages.length} place(s) missing imageUrl`,
      detail: missingImages.map((p) => p.name).join(", "),
    });
  }
  if (reviewErrors.length || emptyReviews.length > 40) {
    findings.push({
      id: "review-gaps",
      severity: "high",
      summary: `${reviewErrors.length} review scrape error(s), ${emptyReviews.length} empty review set(s)`,
      detail: reviewErrors
        .slice(0, 8)
        .map((r) => r.slug)
        .join(", "),
    });
  }
  if (unresolvedMaps.length) {
    findings.push({
      id: "map-gaps",
      severity: "medium",
      summary: `${unresolvedMaps.length} place(s) lack a verified Google place URL`,
      detail: unresolvedMaps.slice(0, 8).join(", "),
    });
  }
  const trendAge = daysSince(trends.updatedAt);
  if (trendAge == null || trendAge > 10) {
    findings.push({
      id: "stale-trends",
      severity: "medium",
      summary: `Trend snapshot is ${trendAge ?? "unknown"} day(s) old`,
      detail: String(trends.updatedAt || "missing"),
    });
  }
  if (topShare >= 0.22) {
    findings.push({
      id: "region-skew",
      severity: "low",
      summary: `${topProvince[0]} holds ${(topShare * 100).toFixed(1)}% of places`,
      detail: provinceEntries
        .slice(0, 6)
        .map(([k, v]) => `${k}:${v}`)
        .join(", "),
    });
  }

  const report = {
    generatedAt: new Date().toISOString(),
    siteUrl: SITE_URL,
    counts: {
      places: indexed.length,
      reviews: Object.keys(reviews).length,
      maps: Object.keys(maps).length,
      missingImages: missingImages.length,
      reviewErrors: reviewErrors.length,
      emptyReviews: emptyReviews.length,
      staleReviews: staleReviews.length,
      unresolvedMaps: unresolvedMaps.length,
      schemaFailures: schema.length,
    },
    freshness: {
      trendsUpdatedAt: trends.updatedAt || null,
      trendAgeDays: trendAge,
      latestReviewFetch: Object.values(reviews)
        .map((v) => v?.fetchedAt)
        .filter(Boolean)
        .sort()
        .at(-1) || null,
    },
    coverage: {
      provinces: Object.fromEntries(provinceEntries),
      topProvince: topProvince[0],
      topShare,
    },
    probes,
    findings,
    retry: {
      missingImageSlugs: missingImages.map((p) => p.slug),
      emptyReviewSlugs: [...new Set(emptyReviews)].slice(0, 20),
      unresolvedMapSlugs: unresolvedMaps.slice(0, 20),
    },
    status: findings.some((f) => f.severity === "critical")
      ? "critical"
      : findings.some((f) => f.severity === "high")
        ? "degraded"
        : findings.length
          ? "watch"
          : "ok",
  };

  return report;
}

function writeReport(report) {
  const dir = path.join(ROOT, "docs/ops/health");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "latest.json"),
    `${JSON.stringify(report, null, 2)}\n`
  );
}

const isMain = process.argv[1]?.endsWith("collect-health.mjs");
if (isMain) {
  const report = await collectHealth();
  if (process.argv.includes("--write")) writeReport(report);
  console.log(JSON.stringify(report, null, 2));
  if (report.status === "critical") process.exitCode = 2;
}
