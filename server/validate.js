// Input helpers that throw HttpError(400) with a readable message (spec 8.3).
// text, integer, boolean, oneOf and symbol read body[key] and return undefined when it is absent, so PATCH can skip it.
// date(value, label) checks a single value such as a URL parameter.
// found(row, 'Thought') throws HttpError(404, 'Thought not found.') when there is no row.
import { SYMBOL_IDS } from '../shared/symbols.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const has = (body, key) => body != null && body[key] !== undefined;

export function text(body, key, { label = key, required = false, allowEmpty = true, max = 500, trim = true } = {}) {
  if (!has(body, key) || body[key] === null) {
    if (required) throw new HttpError(400, `${label} is required.`);
    return undefined;
  }
  if (typeof body[key] !== 'string') throw new HttpError(400, `${label} must be text.`);
  const value = trim ? body[key].trim() : body[key];
  if ((required || !allowEmpty) && !value.trim()) throw new HttpError(400, `${label} can't be empty.`);
  if (value.length > max) throw new HttpError(400, `${label} must be ${max} characters or fewer.`);
  return value;
}

export function integer(body, key, { label = key, required = false, min = 0, max = 100000 } = {}) {
  if (!has(body, key) || body[key] === null || body[key] === '') {
    if (required) throw new HttpError(400, `${label} is required.`);
    return undefined;
  }
  const value = Number(body[key]);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, `${label} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

export function boolean(body, key, { label = key } = {}) {
  if (!has(body, key)) return undefined;
  if (typeof body[key] !== 'boolean') throw new HttpError(400, `${label} must be true or false.`);
  return body[key];
}

export function oneOf(body, key, choices, { label = key, required = false } = {}) {
  if (!has(body, key)) {
    if (required) throw new HttpError(400, `${label} is required.`);
    return undefined;
  }
  if (!choices.includes(body[key])) throw new HttpError(400, `${label} must be one of: ${choices.join(', ')}.`);
  return body[key];
}

export function date(value, label = 'day') {
  const ok = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
  if (!ok) throw new HttpError(400, `${label} must be a date like 2026-11-17.`);
  return value;
}

// body.symbol: undefined when absent, null to clear it, otherwise one of the seven.
export function symbol(body) {
  if (!has(body, 'symbol') || body.symbol === null) return body?.symbol;
  if (!SYMBOL_IDS.includes(body.symbol)) throw new HttpError(400, `Symbol must be one of: ${SYMBOL_IDS.join(', ')}.`);
  return body.symbol;
}

export function found(row, what) {
  if (!row) throw new HttpError(404, `${what} not found.`);
  return row;
}
