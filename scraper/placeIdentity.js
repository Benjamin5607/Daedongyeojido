/**
 * Deterministic place-identity helpers. No network or AI calls.
 * Used by the crawler merge path and the catalog organize job.
 */

const DISTRICT_SUFFIX =
  /-(si|gun|gu|eup|myeon|dong|ri|ro|gil)$/i;

function resolveNameText(name) {
  if (!name) return "";
  if (typeof name === "string") return name;
  return name.ko || name.en || Object.values(name).find((v) => typeof v === "string") || "";
}

function normalizeName(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^0-9a-z가-힣]+/g, "")
    .trim();
}

function namesOf(place) {
  const values = [];
  if (!place) return values;
  if (typeof place.name === "string") {
    values.push(place.name);
  } else if (place.name && typeof place.name === "object") {
    // Compare Korean and English only. Other locales often collapse to a
    // shared Hangul stem after punctuation stripping (e.g. 이기대 …).
    if (place.name.ko) values.push(place.name.ko);
    if (place.name.en) values.push(place.name.en);
  }
  return [...new Set(values.map(normalizeName).filter((v) => v.length >= 2))];
}

function addressText(place) {
  const address = place?.address;
  if (!address) return "";
  if (typeof address === "string") return address;
  return [address.ko, address.en, address.ja, address.zh].filter(Boolean).join(" ");
}

function normalizeAddress(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/대한민국|south korea|republic of korea/g, " ")
    .replace(/[^0-9a-z가-힣]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function addressTokens(place) {
  const text = normalizeAddress(addressText(place));
  if (!text) return [];
  return [...new Set(text.split(" ").filter((token) => token.length >= 2 || /^\d+$/.test(token)))];
}

function canonicalDistrict(value) {
  let next = String(value || "")
    .toLowerCase()
    .trim();
  if (!next) return "";
  let prev = "";
  while (next && next !== prev) {
    prev = next;
    next = next.replace(DISTRICT_SUFFIX, "");
  }
  return next;
}

function regionOf(place) {
  const region = place?.region && typeof place.region === "object" ? place.region : {};
  return {
    province: String(region.province || "").toLowerCase(),
    city: String(region.city || "").toLowerCase(),
    district: canonicalDistrict(region.district),
  };
}

function regionsCompatible(a, b) {
  const left = regionOf(a);
  const right = regionOf(b);
  if (left.province && right.province && left.province !== right.province) {
    return false;
  }
  if (left.city && right.city && left.city !== right.city) {
    return false;
  }
  if (left.district && right.district && left.district !== right.district) {
    return false;
  }
  return true;
}

function namesOverlap(a, b) {
  const left = namesOf(a);
  const right = new Set(namesOf(b));
  return left.some((name) => right.has(name));
}

function addressesOverlap(a, b) {
  const left = addressTokens(a);
  const right = new Set(addressTokens(b));
  if (!left.length || !right.size) return false;
  const shared = left.filter((token) => right.has(token));
  const leftNumbers = left.filter((token) => /^\d+$/.test(token));
  const numberHit = leftNumbers.some((token) => right.has(token));
  return numberHit || shared.length >= 3;
}

/**
 * True when two records describe the same physical place.
 * Different branches (same brand, different district/address) stay distinct.
 */
function isSamePlace(a, b) {
  if (!a || !b) return false;
  if (!regionsCompatible(a, b)) return false;

  const nameHit = namesOverlap(a, b);
  const addressHit = addressesOverlap(a, b);
  if (!nameHit) return false;

  const leftNumbers = addressTokens(a).filter((token) => /^\d+$/.test(token));
  const rightNumbers = addressTokens(b).filter((token) => /^\d+$/.test(token));
  if (
    leftNumbers.length &&
    rightNumbers.length &&
    !leftNumbers.some((token) => rightNumbers.includes(token))
  ) {
    return false;
  }

  // Name match is enough when regions do not conflict. Crawl rows often
  // have Hangul addresses while the catalog stores English, so missing
  // address-token overlap alone must not create a second row.
  return true;
}

function richness(place) {
  const region = regionOf(place);
  const name = place?.name;
  const hangulKo =
    name && typeof name === "object" && /[가-힣]/.test(String(name.ko || "")) ? 2 : 0;
  return (
    (region.city ? 2 : 0) +
    (region.district ? 2 : 0) +
    (place?.imageUrl ? 2 : 0) +
    (typeof place?.address === "object" ? 1 : 0) +
    hangulKo +
    (place?.editorial ? 1 : 0) +
    (place?.trend ? 1 : 0)
  );
}

function mergePlaceRecords(primary, incoming) {
  const richer = richness(incoming) > richness(primary) ? incoming : primary;
  const other = richer === primary ? incoming : primary;
  return {
    ...other,
    ...richer,
    name:
      richer.name && typeof richer.name === "object"
        ? { ...(typeof other.name === "object" ? other.name : {}), ...richer.name }
        : richer.name || other.name,
    region: { ...(other.region || {}), ...(richer.region || {}) },
    address: richer.address || other.address,
    imageUrl: richer.imageUrl || other.imageUrl,
    trend: richer.trend ?? other.trend,
    editorial: richer.editorial || other.editorial,
    localGem: richer.localGem ?? other.localGem,
  };
}

function findOverlapIndex(places, candidate) {
  return places.findIndex((place) => isSamePlace(place, candidate));
}

/**
 * Split crawled rows into truly new places vs overlaps with the existing catalog.
 */
function partitionIncoming(existing, incoming) {
  const fresh = [];
  const overlaps = [];
  const working = [...existing];

  for (const place of incoming) {
    const existingIndex = findOverlapIndex(working, place);
    if (existingIndex >= 0) {
      overlaps.push({ incoming: place, existing: working[existingIndex], index: existingIndex });
      working[existingIndex] = mergePlaceRecords(working[existingIndex], {
        trend: place.trend,
        imageUrl: place.imageUrl,
        query: place.query,
      });
      continue;
    }
    const freshIndex = findOverlapIndex(fresh, place);
    if (freshIndex >= 0) {
      fresh[freshIndex] = mergePlaceRecords(fresh[freshIndex], place);
      continue;
    }
    fresh.push(place);
  }

  return { fresh, overlaps, mergedExisting: working };
}

/**
 * Collapse an entire catalog to unique physical places, keeping the richer row.
 */
function dedupeCatalog(places) {
  const kept = [];
  const dropped = [];

  for (const place of places) {
    const index = findOverlapIndex(kept, place);
    if (index < 0) {
      kept.push(place);
      continue;
    }
    const winner = mergePlaceRecords(kept[index], place);
    dropped.push({
      kept: resolveNameText(winner.name),
      dropped: resolveNameText(place.name),
      themeKept: winner.theme,
      themeDropped: place.theme,
    });
    kept[index] = winner;
  }

  return { places: kept, dropped };
}

function sortCatalog(places) {
  return [...places].sort((a, b) => {
    const left = regionOf(a);
    const right = regionOf(b);
    return (
      left.province.localeCompare(right.province) ||
      left.city.localeCompare(right.city) ||
      left.district.localeCompare(right.district) ||
      String(a.theme || "").localeCompare(String(b.theme || "")) ||
      resolveNameText(a.name).localeCompare(resolveNameText(b.name), "ko")
    );
  });
}

module.exports = {
  normalizeName,
  namesOf,
  canonicalDistrict,
  isSamePlace,
  richness,
  mergePlaceRecords,
  findOverlapIndex,
  partitionIncoming,
  dedupeCatalog,
  sortCatalog,
  resolveNameText,
};
