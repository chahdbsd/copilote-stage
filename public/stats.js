// « Orléans » et « ORLEANS » comptent pour une seule ville.
function groupKey(text) {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]/gu, '');
}

function startOfWeek(now) {
  const daysSinceMonday = (now.getDay() + 6) % 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysSinceMonday);
}

export function summarize(offers, now = new Date()) {
  const cities = new Map();
  let withoutCity = 0;

  for (const { city } of offers) {
    const key = groupKey(city);
    if (!key) {
      withoutCity += 1;
    } else if (cities.has(key)) {
      cities.get(key).count += 1;
    } else {
      cities.set(key, { name: city, count: 1 });
    }
  }

  const monday = startOfWeek(now);
  return {
    total: offers.length,
    companies: new Set(offers.map((offer) => groupKey(offer.company))).size,
    cities: cities.size,
    thisWeek: offers.filter((offer) => new Date(offer.created_at) >= monday).length,
    byCity: [...cities.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'fr')),
    withoutCity,
  };
}
