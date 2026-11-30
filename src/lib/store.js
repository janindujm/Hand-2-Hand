// ---------------------------------------------------------------------------
// API client. All data lives in DynamoDB behind the Lambda API at /api/*
// (served through the same CloudFront domain as the site, so no CORS).
// Privacy rules are enforced on the server; this file only calls endpoints.
// ---------------------------------------------------------------------------
import { useCallback, useEffect, useState } from 'react';

const SESSION_KEY = 'h2h.session';
const REFRESH = 'h2h:refresh';

export class ApiError extends Error {
  constructor(key, status) {
    super(key);
    this.key = key;
    this.status = status;
  }
}

export function getSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    if (s?.token && s.exp > Date.now()) return s;
  } catch {
    /* ignore */
  }
  return null;
}
export const saveSession = (s) => localStorage.setItem(SESSION_KEY, JSON.stringify(s));
export const clearSession = () => localStorage.removeItem(SESSION_KEY);

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => {
  onUnauthorized = fn;
};

export async function api(path, { method = 'GET', body } = {}) {
  const s = getSession();
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(s ? { authorization: `Bearer ${s.token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('common.offline', 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON */
  }
  if (res.status === 401 && s) onUnauthorized();
  if (!res.ok) throw new ApiError(typeof data?.error === 'string' ? data.error : 'common.error', res.status);
  return data;
}

/** Ask every mounted useApi() to reload (after a change). */
export const refreshAll = () => window.dispatchEvent(new Event(REFRESH));

/** Load an endpoint; reloads after mutations, when the tab regains focus, and optionally on an interval. */
export function useApi(path, { poll } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: true });

  const load = useCallback(async () => {
    try {
      const data = await api(path);
      setState({ data, error: null, loading: false });
    } catch (e) {
      setState((s) => ({ ...s, error: e.key || 'common.error', loading: false }));
    }
  }, [path]);

  useEffect(() => {
    load();
    const onRefresh = () => load();
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    window.addEventListener(REFRESH, onRefresh);
    document.addEventListener('visibilitychange', onVisible);
    const id = poll ? setInterval(onVisible, poll) : null;
    return () => {
      window.removeEventListener(REFRESH, onRefresh);
      document.removeEventListener('visibilitychange', onVisible);
      if (id) clearInterval(id);
    };
  }, [load, poll]);

  return { ...state, reload: load };
}

async function post(path, body = {}) {
  const r = await api(path, { method: 'POST', body });
  refreshAll();
  return r;
}

// ------------------------------- students ---------------------------------
export const createRequest = (itemId, note) => post('/requests', { itemId, note });
export const cancelRequest = (code) => post(`/requests/${code}/cancel`);
export const startReturn = (code) => post(`/requests/${code}/return`);
export const sendThanks = (code, text) => post(`/requests/${code}/thanks`, { text });
export const createListing = (listing) => post('/listings', listing);
export const addResource = (r) => post('/resources', r);
export const submitSurvey = (answers) => post('/survey', { answers });

// ------------------------------ coordinator -------------------------------
export const processCode = (code) => post('/coord/process', { code });
export const addWalkIn = (itemId, condition) => post('/coord/walkin', { itemId, condition });
export const endSemester = () => post('/coord/end-semester');
