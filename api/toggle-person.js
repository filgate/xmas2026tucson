import { loadState, saveState, nowIso } from './_store.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { kind, id, field } = body;
    const person = (body.person || '').trim();

    if (!['itinerary', 'meals', 'ideas'].includes(kind) || !id || !field || !person) {
      return res.status(400).json({ error: 'Missing parameters' });
    }

    const state = await loadState();
    const items = state[kind] || [];
    const target = items.find((x) => x.id === id);
    if (!target) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const currentList = Array.isArray(target[field]) ? [...target[field]] : [];
    const idx = currentList.indexOf(person);
    if (idx >= 0) {
      currentList.splice(idx, 1);
    } else {
      currentList.push(person);
    }

    target[field] = currentList;
    target.updatedBy = person;
    target.updatedAt = nowIso();

    await saveState(state);
    return res.status(200).json(state);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
