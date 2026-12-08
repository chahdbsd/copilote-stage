// « Orléans » et « ORLEANS » comptent pour une seule ville.
function groupKey(text) {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]/gu, '');
}

export function summarize(offers) {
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

  return {
    total: offers.length,
    companies: new Set(offers.map((offer) => groupKey(offer.company))).size,
    cities: cities.size,
    byCity: [...cities.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'fr')),
    withoutCity,
  };
}
