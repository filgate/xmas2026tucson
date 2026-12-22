function formatPhotonFeature(feat) {
  const p = feat.properties || {};
  const streetPart = [p.housenumber, p.street].filter(Boolean).join(' ');
  const title = p.name || streetPart || p.city || 'Tucson, AZ';
  const parts = [];
  if (p.name && streetPart) parts.push(streetPart);
  if (p.city) parts.push(p.city);
  if (p.state) parts.push(p.state);
  if (p.postcode) parts.push(p.postcode);
  const sub = parts.join(', ');
  const full = [title, sub].filter(Boolean).join(', ');
  return { title, sub, full };
}

function formatNominatimItem(item) {
  const addr = item.address || {};
  const streetPart = [addr.house_number, addr.road].filter(Boolean).join(' ');
  const title = item.name || streetPart || item.display_name.split(',')[0];
  const city = addr.city || addr.town || addr.village || 'Tucson';
  const state = addr.state || 'AZ';
  const postcode = addr.postcode || '';
  const parts = [];
  if (item.name && streetPart) parts.push(streetPart);
  if (city) parts.push(city);
  if (state) parts.push(state);
  if (postcode) parts.push(postcode);
  const sub = parts.join(', ');
  const full = [title, sub].filter(Boolean).join(', ');
  return { title, sub, full };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const q = String(req.query?.q || '').trim();
  if (q.length < 2) {
    return res.status(200).json({ results: [] });
  }

  const seen = new Set();
  const results = [];

  try {
    const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=32.2226&lon=-110.9747&bbox=-111.3,31.95,-110.65,32.5&limit=6&lang=en`;
    const pRes = await fetch(photonUrl, {
      headers: { 'User-Agent': 'FamilyChristmas2026/1.0' },
    });
    if (pRes.ok) {
      const pData = await pRes.json();
      for (const f of pData.features || []) {
        const item = formatPhotonFeature(f);
        if (item.full && !seen.has(item.full)) {
          seen.add(item.full);
          results.push(item);
        }
      }
    }
  } catch {
    // Fall through to Nominatim
  }

  if (results.length === 0) {
    try {
      const queryWithTucson = /tucson/i.test(q) ? q : `${q}, Tucson, AZ`;
      const nomUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(queryWithTucson)}&limit=6&addressdetails=1`;
      const nRes = await fetch(nomUrl, {
        headers: { 'User-Agent': 'FamilyChristmas2026/1.0' },
      });
      if (nRes.ok) {
        const nData = await nRes.json();
        for (const itemRaw of nData || []) {
          const item = formatNominatimItem(itemRaw);
          if (item.full && !seen.has(item.full)) {
            seen.add(item.full);
            results.push(item);
          }
        }
      }
    } catch {
      // Return empty results
    }
  }

  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ results });
}
