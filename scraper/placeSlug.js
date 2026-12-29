/** Runtime slug helpers — keep in sync with src/lib/places.ts */

function slugify(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function resolveEnglishName(place) {
  if (!place) return "";
  if (typeof place.name === "string") return place.name;
  return place.name?.en || place.name?.ko || "";
}

function indexPlaces(places) {
  const used = new Set();
  return places.map((place, index) => {
    const name = resolveEnglishName(place);
    const province = place.region?.province ?? "korea";
    const district = place.region?.district ?? place.region?.city ?? "";
    const base = slugify(`${name}-${district || province}`) || `place-${index}`;
    let slug = base;
    let suffix = 2;
    while (used.has(slug)) {
      slug = `${base}-${suffix}`;
      suffix += 1;
    }
    used.add(slug);
    return { ...place, slug };
  });
}

module.exports = {
  slugify,
  resolveEnglishName,
  indexPlaces,
};
