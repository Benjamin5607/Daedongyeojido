# Weekly health review

- Generated: 2026-12-29T14:21:39.251Z
- Status before: **degraded**
- Status after: **degraded**
- Review source: rules
- Applied: normalize-places, repair-labels

## Summary

Deterministic fallback plan from health findings. NVIDIA review was unavailable.

## Findings after repair

- **high** `missing-images`: 2 place(s) missing imageUrl
- **high** `review-gaps`: 79 review scrape error(s), 134 empty review set(s)
- **medium** `map-gaps`: 58 place(s) lack a verified Google place URL
- **low** `region-skew`: gyeongnam holds 26.5% of places

## Production probes

- OK 200 https://daedongyeojido-nine.vercel.app/ (38ms, 2146027 bytes)
- OK 200 https://daedongyeojido-nine.vercel.app/planner (24ms, 9372 bytes)
- OK 200 https://daedongyeojido-nine.vercel.app/regions (21ms, 22040 bytes)
- OK 200 https://daedongyeojido-nine.vercel.app/search (25ms, 8689 bytes)
- OK 200 https://daedongyeojido-nine.vercel.app/themes/k-food (63ms, 364614 bytes)
- OK 200 https://daedongyeojido-nine.vercel.app/themes/sanhaeng (80ms, 188595 bytes)
- OK 200 https://daedongyeojido-nine.vercel.app/places/gwangjang-market-jongno (23ms, 34806 bytes)
