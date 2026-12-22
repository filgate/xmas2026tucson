import { loadState } from './_store.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const state = await loadState();
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(state);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
