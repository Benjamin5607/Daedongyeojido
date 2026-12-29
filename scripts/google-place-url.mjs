/** Resolve a Google Maps place URL from search queries. */

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isPlaceUrl(url) {
  return Boolean(url && url.includes("/maps/place") && /!1s/.test(url));
}

async function hrefIfPlace(locator) {
  if (!(await locator.count())) return null;
  const href = await locator.getAttribute("href");
  if (!href) return null;
  const absolute = href.startsWith("http") ? href : `https://www.google.com${href}`;
  return isPlaceUrl(absolute) ? absolute : href.includes("/maps/place") ? absolute : null;
}

export async function resolveGoogleMapsUrl(page, queries, options = {}) {
  const settleMs = options.settleMs ?? 3500;

  for (const query of queries) {
    await page.goto(
      `https://www.google.com/maps/search/${encodeURIComponent(query)}`,
      { waitUntil: "domcontentloaded", timeout: 30000 }
    );

    try {
      await page.waitForURL(/\/maps\/place\//, { timeout: 8000 });
    } catch {
      await sleep(settleMs);
    }

    if (isPlaceUrl(page.url())) {
      return { url: page.url(), query };
    }

    const placeLink = page.locator('a[href*="/maps/place"]').first();
    const linked = await hrefIfPlace(placeLink);
    if (linked && isPlaceUrl(linked)) {
      return { url: linked, query };
    }

    const clickable = (await placeLink.count())
      ? placeLink
      : page.locator("a.hfpxzc").first();
    if (await clickable.count()) {
      await clickable.click({ timeout: 8000 }).catch(() => undefined);
      try {
        await page.waitForURL(/\/maps\/place\//, { timeout: 8000 });
      } catch {
        await sleep(2000);
      }
      if (isPlaceUrl(page.url())) {
        return { url: page.url(), query };
      }
    }
  }

  return null;
}
