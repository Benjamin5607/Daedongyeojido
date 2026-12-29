#!/usr/bin/env node
/**
 * Organize the curated catalog without AI:
 * filter garbage, normalize, drop overlapping duplicates, sort,
 * and remap slug-keyed review/map files.
 *
 * Usage:
 *   node scripts/organize-catalog.js
 *   node scripts/organize-catalog.js --dry-run
 */
const fs = require("fs");
const path = require("path");
const {
  isGarbagePoiName,
  normalizePlaceRecord,
  resolveNameText,
  validatePlaceRecord,
} = require("../scraper/placeQuality");
const { dedupeCatalog, sortCatalog } = require("../scraper/placeIdentity");
const { indexPlaces } = require("../scraper/placeSlug");
const { validatePlaceImages } = require("./validate-place-images.js");

const ROOT = path.join(__dirname, "..");
const PLACES_PATH = path.join(ROOT, "src/data/crawled_places.json");
const REVIEWS_PATH = path.join(ROOT, "src/data/place_reviews.json");
const MAPS_PATH = path.join(ROOT, "src/data/place_map_links.json");
const NAVER_KO_PATH = path.join(ROOT, "src/data/naver_search_ko.json");
const REPORT_DIR = path.join(ROOT, "docs/ops/catalog");

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function restoreHangulName(place, naverKo) {
  const en = place?.name?.en;
  const ko = place?.name?.ko;
  if (en && (!ko || !/[가-힣]/.test(ko)) && naverKo[en] && /[가-힣]/.test(naverKo[en])) {
    return { ...place, name: { ...place.name, ko: naverKo[en] } };
  }
  return place;
}

function remapKeyedFile(beforePlaces, afterPlaces, records) {
  const before = indexPlaces(beforePlaces);
  const after = indexPlaces(afterPlaces);
  const next = {};
  const used = new Set();

  for (const place of after) {
    if (records[place.slug]) {
      next[place.slug] = records[place.slug];
      used.add(place.slug);
    }
  }

  // Carry payload from a dropped duplicate onto the surviving slug when empty.
  for (const oldPlace of before) {
    const payload = records[oldPlace.slug];
    if (!payload) continue;
    const survivor = after.find((candidate) => {
      const { isSamePlace } = require("../scraper/placeIdentity");
      return isSamePlace(oldPlace, candidate);
    });
    if (!survivor) continue;
    if (!next[survivor.slug]) {
      next[survivor.slug] = payload;
      used.add(survivor.slug);
    }
  }

  const droppedKeys = Object.keys(records).filter((key) => !next[key]);
  return { records: next, droppedKeys };
}

function organizeCatalog(options = {}) {
  const dryRun = Boolean(options.dryRun);
  const places = readJson(PLACES_PATH, []);
  if (!Array.isArray(places)) {
    throw new Error("crawled_places.json must be an array");
  }
  const naverKo = readJson(NAVER_KO_PATH, {});
  const reviews = readJson(REVIEWS_PATH, {});
  const maps = readJson(MAPS_PATH, {});

  const removedGarbage = [];
  const normalized = [];
  for (const place of places) {
    if (isGarbagePoiName(place.name)) {
      removedGarbage.push(resolveNameText(place.name));
      continue;
    }
    normalized.push(restoreHangulName(normalizePlaceRecord(place), naverKo));
  }

  const { places: unique, dropped } = dedupeCatalog(normalized);
  const organized = sortCatalog(unique);

  let invalid = 0;
  for (const place of organized) {
    if (!validatePlaceRecord(place).ok) invalid += 1;
  }
  validatePlaceImages(organized);

  const remappedReviews = remapKeyedFile(places, organized, reviews);
  const remappedMaps = remapKeyedFile(places, organized, maps);

  const report = {
    generatedAt: new Date().toISOString(),
    dryRun,
    before: places.length,
    after: organized.length,
    removedGarbage: removedGarbage.length,
    removedGarbageSamples: removedGarbage.slice(0, 20),
    duplicatesRemoved: dropped.length,
    duplicateSamples: dropped.slice(0, 20),
    invalid,
    reviewsBefore: Object.keys(reviews).length,
    reviewsAfter: Object.keys(remappedReviews.records).length,
    mapsBefore: Object.keys(maps).length,
    mapsAfter: Object.keys(remappedMaps.records).length,
    droppedReviewKeys: remappedReviews.droppedKeys.length,
    droppedMapKeys: remappedMaps.droppedKeys.length,
  };

  if (!dryRun) {
    writeJson(PLACES_PATH, organized);
    writeJson(REVIEWS_PATH, remappedReviews.records);
    writeJson(MAPS_PATH, remappedMaps.records);
    writeJson(path.join(REPORT_DIR, "latest.json"), report);
    const md = [
      "# Catalog organize",
      "",
      `- Generated: ${report.generatedAt}`,
      `- Places: ${report.before} → ${report.after}`,
      `- Garbage removed: ${report.removedGarbage}`,
      `- Duplicates removed: ${report.duplicatesRemoved}`,
      `- Invalid after organize: ${report.invalid}`,
      `- Reviews: ${report.reviewsBefore} → ${report.reviewsAfter}`,
      `- Map links: ${report.mapsBefore} → ${report.mapsAfter}`,
      "",
      "This job uses local filters only. It does not call NVIDIA or any other AI API.",
      "",
    ];
    if (dropped.length) {
      md.push("## Duplicate samples", "");
      for (const item of dropped.slice(0, 20)) {
        md.push(`- kept **${item.kept}** (${item.themeKept}); dropped ${item.dropped} (${item.themeDropped})`);
      }
      md.push("");
    }
    fs.mkdirSync(REPORT_DIR, { recursive: true });
    fs.writeFileSync(path.join(REPORT_DIR, "latest.md"), `${md.join("\n")}\n`);
  }

  return report;
}

if (require.main === module) {
  const report = organizeCatalog({ dryRun: process.argv.includes("--dry-run") });
  console.log(JSON.stringify(report, null, 2));
  if (report.invalid) process.exit(1);
}

module.exports = { organizeCatalog };
