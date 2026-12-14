// The error classifier (v12 section 5): one test per row of the plan's table. The three P4 bodies
// are read verbatim from fixtures/gemini-api-errors/; the 429 and 5xx bodies are Google's documented
// shapes (https://ai.google.dev/gemini-api/docs/troubleshooting and the RESOURCE_EXHAUSTED body
// Google sends with a QuotaFailure detail).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { classifyHttpError, classifyThrown, describeFailure, GeminiApiError } from './geminiErrors';

const fixture = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../../fixtures/gemini-api-errors/${name}`, import.meta.url)), 'utf8');

const BODY_400_KEY = fixture('400-api-key-invalid.json');
const BODY_403_EMPTY_KEY = fixture('403-empty-key-access-denied.json');
const BODY_404_MODEL = fixture('404-bad-model.json');

/** Google's 429 with a QuotaFailure naming the quota (quotaId per day or per minute). */
function body429(quotaId: string | null): string {
  const details: unknown[] = [];
  if (quotaId) {
    details.push({
      '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
      violations: [
        {
          quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests',
          quotaId,
          quotaDimensions: { location: 'global', model: 'gemini-3.5-flash-lite' },
          quotaValue: '20',
        },
      ],
    });
  }
  details.push({ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '43s' });
  return JSON.stringify({
    error: {
      code: 429,
      message: 'You exceeded your current quota, please check your plan and billing details.',
      status: 'RESOURCE_EXHAUSTED',
      details,
    },
  });
}

const body5xx = (code: number, status: string, message: string): string =>
  JSON.stringify({ error: { code, message, status } });

/** A Google error body with one ErrorInfo reason. */
const withReason = (code: number, status: string, reason: string | null): string =>
  JSON.stringify({
    error: {
      code,
      message: 'Something about the request.',
      status,
      ...(reason ? { details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'googleapis.com' }] } : {}),
    },
  });

describe('classifyHttpError (P4: by status and reason, never status alone)', () => {
  it('400 API_KEY_INVALID, 401 and 403 ACCESS_DENIED are all bad-key', () => {
    expect(classifyHttpError(400, BODY_400_KEY)).toEqual({ kind: 'bad-key', quotaScope: null });
    expect(classifyHttpError(401, '')).toEqual({ kind: 'bad-key', quotaScope: null });
    expect(classifyHttpError(401, '<html>Unauthorized</html>').kind).toBe('bad-key'); // any body (B13)
    expect(classifyHttpError(401, withReason(401, 'UNAUTHENTICATED', 'CREDENTIALS_MISSING')).kind).toBe('bad-key');
    expect(classifyHttpError(403, BODY_403_EMPTY_KEY)).toEqual({ kind: 'bad-key', quotaScope: null });
  });

  it('400 with another reason is bad-request', () => {
    expect(classifyHttpError(400, withReason(400, 'INVALID_ARGUMENT', 'FIELD_INVALID')).kind).toBe('bad-request');
    expect(classifyHttpError(400, withReason(400, 'FAILED_PRECONDITION', null)).kind).toBe('bad-request');
  });

  it('403 with another reason is unknown', () => {
    expect(classifyHttpError(403, withReason(403, 'PERMISSION_DENIED', 'API_KEY_SERVICE_BLOCKED')).kind).toBe('unknown');
    expect(classifyHttpError(403, withReason(403, 'PERMISSION_DENIED', null)).kind).toBe('unknown');
  });

  it('the 404 model body is bad-model; another 404 is unknown', () => {
    expect(classifyHttpError(404, BODY_404_MODEL)).toEqual({ kind: 'bad-model', quotaScope: null });
    expect(classifyHttpError(404, withReason(404, 'NOT_FOUND', null)).kind).toBe('unknown');
  });

  it('429 is quota; the quota scope is set only when the body names it', () => {
    expect(classifyHttpError(429, body429('GenerateRequestsPerDayPerProjectPerModel-FreeTier'))).toEqual({
      kind: 'quota',
      quotaScope: 'day',
    });
    expect(classifyHttpError(429, body429('GenerateRequestsPerMinutePerProjectPerModel-FreeTier'))).toEqual({
      kind: 'quota',
      quotaScope: 'minute',
    });
    expect(classifyHttpError(429, body429(null))).toEqual({ kind: 'quota', quotaScope: null });
    expect(classifyHttpError(429, '')).toEqual({ kind: 'quota', quotaScope: null });
    expect(classifyHttpError(429, 'Too Many Requests')).toEqual({ kind: 'quota', quotaScope: null });
  });

  it('5xx is server (504, a deadline, is timeout)', () => {
    expect(classifyHttpError(500, body5xx(500, 'INTERNAL', 'An internal error has occurred.')).kind).toBe('server');
    expect(classifyHttpError(503, body5xx(503, 'UNAVAILABLE', 'The model is overloaded. Please try again later.')).kind).toBe(
      'server',
    );
    expect(classifyHttpError(502, '<html>Bad Gateway</html>').kind).toBe('server');
    expect(classifyHttpError(504, body5xx(504, 'DEADLINE_EXCEEDED', 'Deadline expired.')).kind).toBe('timeout');
  });

  it('a non-JSON body is unknown and never shown', () => {
    expect(classifyHttpError(400, '<html><body>Bad Request</body></html>')).toEqual({ kind: 'unknown', quotaScope: null });
    expect(classifyHttpError(404, 'models/x is not found')).toEqual({ kind: 'unknown', quotaScope: null });
    expect(classifyHttpError(403, '')).toEqual({ kind: 'unknown', quotaScope: null });
    // Never shown: the kind is all that travels to the popup; the body stays in the detail (console).
    const failure = describeFailure(new GeminiApiError('unknown', 'HTTP 400: <html>Bad Request</html>'), true);
    expect(failure).toEqual({ kind: 'unknown', quotaScope: null, detail: 'HTTP 400: <html>Bad Request</html>' });
  });

  it('a status with no row is unknown', () => {
    expect(classifyHttpError(409, withReason(409, 'ABORTED', null)).kind).toBe('unknown');
  });
});

describe('classifyThrown', () => {
  it('an "Extension context invalidated" error is extension-updated, online or not', () => {
    expect(classifyThrown(new Error('Extension context invalidated.'), true)).toBe('extension-updated');
    expect(classifyThrown(new Error('Extension context invalidated.'), false)).toBe('extension-updated');
    expect(classifyThrown('Extension context invalidated.', true)).toBe('extension-updated');
  });

  it('a TypeError while offline is offline; a network TypeError online is offline too', () => {
    expect(classifyThrown(new TypeError('Failed to fetch'), false, { network: true })).toBe('offline');
    expect(classifyThrown(new TypeError('Failed to fetch'), true)).toBe('offline');
    expect(classifyThrown(new TypeError('network error'), true)).toBe('offline');
  });

  it('the offline rule is for the network call only: a fetch failure of any message while offline is offline', () => {
    expect(classifyThrown(new TypeError('Something unusual'), false, { network: true })).toBe('offline');
    expect(classifyThrown(new Error('The connection was reset'), false, { network: true })).toBe('offline');
  });

  it('a local error while offline is not offline (fix 1, Minor 3)', () => {
    // A prepare or IndexedDB failure is not the Gemini API being out of reach.
    expect(classifyThrown(new Error('IndexedDB: the transaction was aborted'), false)).toBe('unknown');
    expect(classifyThrown(new TypeError("Cannot read properties of undefined (reading 'get')"), false)).toBe('unknown');
    expect(describeFailure(new Error('index unreadable'), false).kind).toBe('unknown');
  });

  it('any other TypeError online is unknown (a bug is not the network)', () => {
    expect(classifyThrown(new TypeError("Cannot read properties of undefined (reading 'x')"), true)).toBe('unknown');
  });

  it('a GeminiApiError keeps its kind; a TimeoutError is timeout', () => {
    expect(classifyThrown(new GeminiApiError('blocked', 'SAFETY'), true)).toBe('blocked');
    const timeout = Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' });
    expect(classifyThrown(timeout, true)).toBe('timeout');
  });

  it('describeFailure keeps the quota scope of a quota error only', () => {
    expect(describeFailure(new GeminiApiError('quota', 'HTTP 429: …', 'day'), true)).toEqual({
      kind: 'quota',
      quotaScope: 'day',
      detail: 'HTTP 429: …',
    });
    expect(describeFailure(new Error('boom'), true)).toEqual({ kind: 'unknown', quotaScope: null, detail: 'boom' });
  });
});
