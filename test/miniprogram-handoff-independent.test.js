'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHandoff, cookieHeader } = require('../miniprogram-web-login');
test('handoff is owner-bound and single-use', () => { const h = createHandoff(); const s = h.start(); const actor = { valid: () => true }; const proof = h.approve(s.code, actor); assert.ok(proof); assert.equal(h.approve(s.code, actor), null); assert.equal(h.finish(s.code, 'x'.repeat(32), proof), null); assert.equal(h.finish(s.code, s.cookie, proof), actor); assert.equal(h.finish(s.code, s.cookie, proof), null); });
test('expired handoff cannot be approved', () => { let now = 0; const h = createHandoff({ clock: () => now }); const s = h.start(); now = 120000; assert.equal(h.approve(s.code, { valid: () => true }), null); });
test('revoked actor cannot finish or retry', () => { let valid = true; const h = createHandoff(); const s = h.start(); const actor = { valid: () => valid }; const proof = h.approve(s.code, actor); valid = false; assert.equal(h.finish(s.code, s.cookie, proof), null); valid = true; assert.equal(h.finish(s.code, s.cookie, proof), null); });
test('wrong proof exhausts the attempt budget', () => { const h = createHandoff(); const s = h.start(); const proof = h.approve(s.code, { valid: () => true }); for (let i = 0; i < 5; i++) assert.equal(h.finish(s.code, s.cookie, 'x'.repeat(12)), null); assert.equal(h.finish(s.code, s.cookie, proof), null); });
test('handoff cookie uses protective attributes', () => { const c = cookieHeader('value', 120); assert.match(c, /; HttpOnly;/); assert.match(c, /; Secure;/); assert.match(c, /; SameSite=Strict;/); assert.match(c, /; Max-Age=120/); });
