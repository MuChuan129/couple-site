'use strict';

const { createHmac, randomBytes, randomInt } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

const TTL_MS = 180_000;
const WINDOW_MS = 10_000;
const ISSUES_PER_SOURCE = 80;
const MAX_SOURCE_WINDOWS = 128;
const MAX_LIVE = 512;
const MAX_LIVE_PER_SOURCE = 80;
const MAX_ISSUING = 8;
const MAX_PAYLOAD_BYTES = 4_096;
const HEX_SIGNATURE = /^[a-f0-9]{64}$/;
const HEX_KEY = /^[a-fA-F0-9]{64}$/;
const PURPOSE = 'couple-login';

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function parsePayload(value) {
  if (typeof value !== 'string' || !value.length || value.length > MAX_PAYLOAD_BYTES ||
      value.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value) return null;
  try {
    const parsed = JSON.parse(bytes.toString('utf8'));
    const challenge = parsed?.challenge;
    const solution = parsed?.solution;
    if (!isRecord(parsed) || !isRecord(challenge) || !isRecord(challenge.parameters) ||
        typeof challenge.signature !== 'string' || !HEX_SIGNATURE.test(challenge.signature) ||
        !isRecord(solution) || !Number.isInteger(solution.counter) || solution.counter < 0 ||
        solution.counter > 0xFFFFFFFF || typeof solution.derivedKey !== 'string' ||
        !HEX_KEY.test(solution.derivedKey)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function createLoginAltcha({
  lib = require('altcha-lib'),
  deriveKey = require('altcha-lib/algorithms/pbkdf2').deriveKey,
  secret = randomBytes(32).toString('hex'),
  now = Date.now,
  random = randomInt,
} = {}) {
  if (typeof secret !== 'string' || !secret) throw new TypeError('Missing ALTCHA signing secret');
  const keySecret = createHmac('sha256', secret).update('couple-login:altcha-key').digest('hex');
  const live = new Map();
  const sourceWindows = new Map();
  const issuingBySource = new Map();
  let issuing = 0;

  async function issue(source) {
    if (typeof source !== 'string' || !source || source.length > 512 || issuing >= MAX_ISSUING) return null;
    const time = now();
    for (const [key, slot] of sourceWindows) if (slot.until <= time) sourceWindows.delete(key);
    for (const [id, slot] of live) if (slot.until <= time) live.delete(id);
    if (live.size + issuing >= MAX_LIVE) return null;
    let liveForSource = issuingBySource.get(source) || 0;
    for (const slot of live.values()) if (slot.source === source) liveForSource++;
    if (liveForSource >= MAX_LIVE_PER_SOURCE) return null;

    let budget = sourceWindows.get(source);
    if (!budget) {
      if (sourceWindows.size >= MAX_SOURCE_WINDOWS) return null;
      budget = { until:time + WINDOW_MS, count:0 };
      sourceWindows.set(source, budget);
    }
    if (budget.count >= ISSUES_PER_SOURCE) return null;
    budget.count++;
    issuing++;
    issuingBySource.set(source, (issuingBySource.get(source) || 0) + 1);
    try {
      const until = (Math.floor(time / 1_000) * 1_000) + TTL_MS;
      const created = await lib.createChallenge({
        algorithm:'PBKDF2/SHA-256',
        cost:1000,
        counter:random(1000, 3001),
        expiresAt:until / 1_000,
        data:{ purpose:PURPOSE },
        deriveKey,
        hmacSignatureSecret:secret,
        hmacKeySignatureSecret:keySecret,
      });
      // Remember exactly what was emitted through HTTP, not the library's
      // optional undefined fields. Do not keep the caller's mutable object.
      const challenge = JSON.parse(JSON.stringify(created));
      if (!challenge?.parameters || challenge.parameters.data?.purpose !== PURPOSE ||
          typeof challenge.signature !== 'string' || !HEX_SIGNATURE.test(challenge.signature) ||
          !HEX_SIGNATURE.test(challenge.parameters.keySignature || '') ||
          challenge.parameters.expiresAt !== until / 1_000) throw new Error('Invalid signed ALTCHA challenge');
      if (until <= now() || live.has(challenge.signature)) return null;
      live.set(challenge.signature, { source, until, challenge });
      return structuredClone(challenge);
    } finally {
      issuing--;
      const pending = issuingBySource.get(source) - 1;
      if (pending) issuingBySource.set(source, pending);
      else issuingBySource.delete(source);
    }
  }

  async function verify(source, value) {
    const submitted = parsePayload(value);
    if (!submitted) return 'invalid';
    const id = submitted.challenge.signature;
    const issued = live.get(id);
    if (!issued || issued.source !== source) return 'expired';
    if (issued.until <= now()) {
      live.delete(id);
      return 'expired';
    }
    if (!isDeepStrictEqual(submitted.challenge, issued.challenge)) return 'invalid';
    // Reserve synchronously. A matching proof may be checked only once, even
    // when the official verifier yields or the later password check fails.
    live.delete(id);
    const { counter, derivedKey } = submitted.solution;
    const result = await lib.verifySolution({
      challenge:issued.challenge,
      solution:{ counter, derivedKey },
      deriveKey,
      hmacSignatureSecret:secret,
      hmacKeySignatureSecret:keySecret,
    });
    if (result.expired || issued.until <= now()) return 'expired';
    return result.verified === true ? 'ok' : 'invalid';
  }

  return Object.freeze({ issue, verify });
}

module.exports = { createLoginAltcha };
