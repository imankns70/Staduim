import { kv } from 'sdk';
import { API_FOOTBALL_APPROVED, API_FOOTBALL_COMPETITIONS } from '../lib/apiFootball.js';

export default async function (input = {}) {
  const { competitions } = input;
  if (!Array.isArray(competitions) || competitions.some(value => !API_FOOTBALL_COMPETITIONS.includes(value))) {
    throw new Error('Provide verified API-Football competition keys');
  }
  const approved = [...new Set(competitions)];
  await kv.set(API_FOOTBALL_APPROVED, approved);
  return { approved };
}
