import crypto from 'node:crypto';
import { loadState, saveState, nowIso } from './_store.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { kind, id, isNew } = body;
    const updatedBy = (body.updatedBy || 'Family').trim();
    const fields = body.fields || {};
    const appendNotes = body.appendNotes || {};
    const removeNoteIds = body.removeNoteIds || {};

    if (!['itinerary', 'meals', 'ideas', 'travel'].includes(kind)) {
      return res.status(400).json({ error: 'Invalid kind' });
    }

    const state = await loadState();
    if (!Array.isArray(state[kind])) state[kind] = [];
    const items = state[kind];

    let target;
    if (isNew) {
      const newId = `${kind.slice(0, 3)}-${Math.floor(Date.now() / 1000)}-${crypto.randomBytes(3).toString('hex')}`;
      if (kind === 'itinerary') {
        target = {
          id: newId,
          dayId: fields.dayId || 'mon-21',
          date: fields.date || 'Mon, Dec 21',
          partOfDay: fields.partOfDay || 'Afternoon',
          time: '',
          activity: '',
          where: '',
          who: [],
          status: 'Idea',
          notes: [],
          updatedBy,
          updatedAt: nowIso(),
        };
        items.push(target);
      } else if (kind === 'meals') {
        target = {
          id: newId,
          dayId: fields.dayId || 'mon-21',
          date: fields.date || 'Mon, Dec 21',
          meal: fields.meal || 'Dinner',
          menu: '',
          hosts: [],
          bringing: [],
          dietary: [],
          updatedBy,
          updatedAt: nowIso(),
        };
        items.push(target);
      } else if (kind === 'ideas') {
        target = {
          id: newId,
          idea: '',
          suggestedBy: updatedBy,
          preferredTime: '',
          details: [],
          interested: [updatedBy],
          status: 'Idea',
          updatedBy,
          updatedAt: nowIso(),
        };
        items.unshift(target);
      } else {
        target = {
          id: newId,
          group: updatedBy,
          peopleCount: '1',
          arrival: '',
          departure: '',
          notes: [],
          updatedBy,
          updatedAt: nowIso(),
        };
        items.push(target);
      }
    } else {
      target = items.find((x) => x.id === id);
      if (!target) {
        return res.status(404).json({ error: 'Item not found' });
      }
    }

    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined && v !== null) {
        target[k] = v;
      }
    }

    for (const [noteField, removeIds] of Object.entries(removeNoteIds)) {
      if (Array.isArray(removeIds) && removeIds.length > 0 && Array.isArray(target[noteField])) {
        const removeSet = new Set(removeIds);
        target[noteField] = target[noteField].filter((n) => !removeSet.has(n.id));
      }
    }

    for (const [noteField, noteText] of Object.entries(appendNotes)) {
      const text = (noteText || '').trim();
      if (text) {
        const list = Array.isArray(target[noteField]) ? [...target[noteField]] : [];
        list.push({
          id: `n-${crypto.randomBytes(4).toString('hex')}`,
          author: updatedBy,
          text,
          ts: nowIso(),
        });
        target[noteField] = list;
      }
    }

    target.updatedBy = updatedBy;
    target.updatedAt = nowIso();

    await saveState(state);
    return res.status(200).json(state);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
