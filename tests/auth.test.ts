import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSessionToken,
  isSafeCookieMutationRequest,
  parseCookieHeader,
  verifySessionTokenPayload,
} from '../server/auth.ts';

test('createSessionToken supports custom Remember Me TTL and verifies signature', () => {
  const shortToken = createSessionToken({ id: 'user_1', email: 'a@example.com', tokenVersion: 2 });
  const longToken = createSessionToken(
    { id: 'user_1', email: 'a@example.com', tokenVersion: 2 },
    30 * 24 * 60 * 60 * 1000
  );

  const decodedShort = verifySessionTokenPayload(shortToken);
  const decodedLong = verifySessionTokenPayload(longToken);
  assert.deepEqual(decodedShort, { sub: 'user_1', email: 'a@example.com', tv: 2 });
  assert.deepEqual(decodedLong, { sub: 'user_1', email: 'a@example.com', tv: 2 });

  const shortPayload = JSON.parse(Buffer.from(shortToken.split('.')[0], 'base64url').toString('utf8')) as {
    iat: number;
    exp: number;
  };
  const longPayload = JSON.parse(Buffer.from(longToken.split('.')[0], 'base64url').toString('utf8')) as {
    iat: number;
    exp: number;
  };

  assert.equal(shortPayload.exp - shortPayload.iat, 7 * 24 * 60 * 60 * 1000);
  assert.equal(longPayload.exp - longPayload.iat, 30 * 24 * 60 * 60 * 1000);

  const tampered = `${longToken.slice(0, -2)}xx`;
  assert.equal(verifySessionTokenPayload(tampered), null);
});

test('parseCookieHeader extracts cookie pairs safely', () => {
  const parsed = parseCookieHeader('foo=bar; chartbazaar_session=abc%2Edef%3D; empty=');
  assert.equal(parsed.foo, 'bar');
  assert.equal(parsed.chartbazaar_session, 'abc.def=');
  assert.equal(parsed.empty, '');
  assert.deepEqual(parseCookieHeader(undefined), {});
});

test('isSafeCookieMutationRequest enforces Origin and X-Requested-With checks on mutations', () => {
  assert.equal(
    isSafeCookieMutationRequest({
      method: 'GET',
      headers: {},
    }),
    true
  );

  assert.equal(
    isSafeCookieMutationRequest({
      method: 'POST',
      headers: {
        origin: 'https://chartbazaar.onrender.com',
        host: '127.0.0.1:3000',
        'x-forwarded-host': 'chartbazaar.onrender.com',
      },
    }),
    true
  );

  assert.equal(
    isSafeCookieMutationRequest({
      method: 'PUT',
      headers: {
        origin: 'https://evil.example',
        host: 'chartbazaar.onrender.com',
        'x-requested-with': 'ChartBazaar',
      },
    }),
    false
  );

  assert.equal(
    isSafeCookieMutationRequest({
      method: 'DELETE',
      headers: {
        host: 'chartbazaar.onrender.com',
      },
    }),
    false
  );

  assert.equal(
    isSafeCookieMutationRequest({
      method: 'POST',
      headers: {
        host: 'chartbazaar.onrender.com',
        'x-requested-with': 'ChartBazaar',
      },
    }),
    true
  );
});
