# Catalog overlap check and organize

The crawler writes `src/data/crawled_places.json`. Before a newly crawled row is enriched or inserted, `scraper/placeIdentity.js` compares it with the existing catalog.

A row is treated as the same place when names overlap and province/city/district do not conflict. Different branches of the same brand stay separate.

Sunday 10:00 UTC, `.github/workflows/organize-catalog.yml` runs `npm run catalog:organize`:

1. Drop garbage POIs
2. Normalize names and region codes
3. Restore Hangul `name.ko` from `naver_search_ko.json` when needed
4. Collapse overlapping duplicates, keeping the richer record
5. Sort by province / city / district / theme / name
6. Remap `place_reviews.json` and `place_map_links.json` onto surviving slugs

This organize job does not call NVIDIA or any other AI API.
