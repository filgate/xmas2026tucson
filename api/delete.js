import { loadState, saveState } from './_store.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { kind, id } = body;
    if (!['itinerary', 'meals', 'ideas', 'travel'].includes(kind) || !id) {
      return res.status(400).json({ error: 'Missing kind or id' });
    }

    const state = await loadState();
    const items = state[kind] || [];
    const next = items.filter((x) => x.id !== id);
    if (next.length === items.length) {
      return res.status(404).json({ error: 'Item not found' });
    }
    state[kind] = next;
    await saveState(state);
    return res.status(200).json(state);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
