import fs from 'node:fs';
import path from 'node:path';

const STATE_KEY = 'fc2026:state';

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    throw new Error(
      'Missing Upstash/KV environment variables. Connect Upstash Redis in Vercel Storage.'
    );
  }
  return { url: url.replace(/\/$/, ''), token };
}

function loadSeedData() {
  const seedPath = path.join(process.cwd(), 'seed_data.json');
  return JSON.parse(fs.readFileSync(seedPath, 'utf-8'));
}

async function redisCommand(command, ...args) {
  const { url, token } = getRedisConfig();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify([command, ...args]),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Redis error (${res.status}): ${text}`);
  }
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data.result;
}

export async function loadState() {
  const raw = await redisCommand('GET', STATE_KEY);
  if (!raw) {
    const seed = loadSeedData();
    await saveState(seed);
    return seed;
  }
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

export async function saveState(state) {
  await redisCommand('SET', STATE_KEY, JSON.stringify(state));
}

export function nowIso() {
  return new Date().toISOString();
}
