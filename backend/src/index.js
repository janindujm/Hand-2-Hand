// ---------------------------------------------------------------------------
// Hand-2-Hand API (AWS Lambda, behind API Gateway HTTP API, served at /api/*).
//
// Privacy is enforced here, not in the browser:
//  - users are identified by an HMAC of their faculty email (never stored)
//  - every response is shaped per role; nobody receives another person's id
//  - requests and listings are matched by item + code only
//
// NOTE: CloudFront turns origin 403/404 responses into the SPA's index.html,
// so this API never returns 403 or 404. It uses 400 / 401 / 409 instead.
// ---------------------------------------------------------------------------
import crypto from 'node:crypto';
import { CONDITIONS, ITEM_IDS } from './catalogue.js';
import * as db from './db.js';

const SECRET = process.env.TOKEN_SECRET;
const COORDINATOR_CODE = process.env.COORDINATOR_CODE || '';
// "*" (default) = any valid email. Otherwise a comma list: "@x.ac.lk" exact domain, ".ac.lk" any subdomain.
const SUFFIXES = (process.env.ALLOWED_EMAIL_SUFFIXES || '*')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean);

const ACTIVE = ['open', 'matched', 'ready'];
const FULFILLED = ['collected', 'returning', 'returned'];
const SYSTEM_OWNERS = ['walkin', 'reuse'];
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DAY = 86_400_000;

class ApiError extends Error {
  constructor(status, key) {
    super(key);
    this.status = status;
    this.key = key;
  }
}
const bad = (key) => new ApiError(400, key);
const conflict = (key) => new ApiError(409, key);

const ts = (n = Date.now()) => String(n).padStart(15, '0');
const randomChars = (n) => Array.from(crypto.randomBytes(n), (b) => ALPHABET[b % ALPHABET.length]).join('');
const hmac = (s) => crypto.createHmac('sha256', SECRET).update(s).digest();
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function semesterLabel(d = new Date()) {
  return `${d.getFullYear()} · S${d.getMonth() < 6 ? 1 : 2}`;
}

// ------------------------------- auth -------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function isAllowedEmail(email) {
  if (!EMAIL_RE.test(email)) return false;
  if (SUFFIXES.includes('*')) return true;
  const domain = email.split('@')[1];
  return SUFFIXES.some((s) => (s.startsWith('@') ? email.endsWith(s) : `.${domain}`.endsWith(s.startsWith('.') ? s : `.${s}`)));
}

const b64u = (x) => Buffer.from(x).toString('base64url');
function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

function signToken(payload) {
  const body = b64u(JSON.stringify(payload));
  return `${body}.${b64u(hmac(`token|${body}`))}`;
}

function verifyToken(header) {
  const token = String(header || '').replace(/^Bearer\s+/i, '');
  const [body, sig] = token.split('.');
  if (!body || !sig || !safeEqual(sig, b64u(hmac(`token|${body}`)))) throw new ApiError(401, 'auth.required');
  const p = JSON.parse(Buffer.from(body, 'base64url').toString());
  if (!p.exp || p.exp < Date.now()) throw new ApiError(401, 'auth.expired');
  return p;
}

async function login(body) {
  const email = str(body.email, 200).toLowerCase();
  if (!isAllowedEmail(email)) throw bad(EMAIL_RE.test(email) ? 'login.errDomain' : 'login.errEmail');
  let role = 'student';
  if (body.coordinatorCode !== undefined && body.coordinatorCode !== null) {
    if (!COORDINATOR_CODE || !safeEqual(str(body.coordinatorCode, 200), COORDINATOR_CODE)) throw bad('login.errCode');
    role = 'coordinator';
  }
  const sub = hmac(`owner|${email}`).toString('hex').slice(0, 24);
  const exp = Date.now() + (role === 'coordinator' ? DAY / 2 : 30 * DAY);
  const domain = email.split('@')[1];
  return { token: signToken({ sub, role, domain, exp }), session: { role, domain, exp } };
}

// ------------------------------- helpers ----------------------------------

async function getMeta() {
  let m = await db.get('META', 'STATE');
  if (!m?.semester) {
    await db.update({
      Key: { pk: 'META', sk: 'STATE' },
      // Placeholders (#x) because some of these names are DynamoDB reserved words (e.g. "archive").
      UpdateExpression: 'SET #sem = if_not_exists(#sem, :s), #st = if_not_exists(#st, :t), #ar = if_not_exists(#ar, :a), #fu = if_not_exists(#fu, :z), #re = if_not_exists(#re, :z)',
      ExpressionAttributeNames: { '#sem': 'semester', '#st': 'startedAt', '#ar': 'archive', '#fu': 'fulfilled', '#re': 'returned' },
      ExpressionAttributeValues: { ':s': semesterLabel(), ':t': Date.now(), ':a': [], ':z': 0 },
    });
    m = await db.get('META', 'STATE');
  }
  return m;
}

const addLog = (code, action, itemId) => db.put({ pk: 'LOG', sk: `${ts()}#${randomChars(4)}`, code, action, itemId, at: Date.now() });

/** Insert an item under a fresh random code, retrying on the (unlikely) collision. */
async function putWithCode(prefix, build) {
  for (let i = 0; i < 6; i++) {
    const code = `${prefix}-${randomChars(4)}`;
    const item = build(code);
    try {
      await db.put(item, 'attribute_not_exists(pk)');
      return item;
    } catch (e) {
      if (!db.isConditionFail(e)) throw e;
    }
  }
  throw new Error('could not allocate code');
}

function listingItem(code, { ownerId, itemId, condition, anonymous, alias, received }) {
  const now = Date.now();
  return {
    pk: `OFF#${code}`,
    sk: 'A',
    type: 'OFF',
    code,
    ownerId,
    itemId,
    condition,
    anonymous: !!anonymous,
    alias: anonymous ? '' : alias,
    received: !!received,
    status: 'available',
    createdAt: now,
    gsi1pk: `OWNER#${ownerId}`,
    gsi1sk: `OFF#${ts(now)}`,
    gsi2pk: `AVAIL#${itemId}`,
    gsi2sk: `${received ? 0 : 1}#${ts(now)}`, // items already at the point are matched first
    gsi3pk: 'TYPE#OFF',
    gsi3sk: ts(now),
  };
}

// ------------------------------- matching ---------------------------------

/** Atomically pair one request with one listing. Returns 'ok' | 'req-gone' | 'listing-gone'. */
async function tryMatch(r, l) {
  try {
    await db.transact([
      {
        Update: {
          Key: { pk: r.pk, sk: 'A' },
          UpdateExpression: 'SET #s = :st, listingCode = :lc REMOVE gsi2pk, gsi2sk',
          ConditionExpression: '#s = :open',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: { ':st': l.received ? 'ready' : 'matched', ':lc': l.code, ':open': 'open' },
        },
      },
      {
        Update: {
          Key: { pk: l.pk, sk: 'A' },
          UpdateExpression: 'SET matchedTo = :rc REMOVE gsi2pk, gsi2sk',
          ConditionExpression: '#s = :av AND attribute_not_exists(matchedTo) AND received = :rv',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: { ':rc': r.code, ':av': 'available', ':rv': !!l.received },
        },
      },
    ]);
  } catch (e) {
    if (e?.name !== 'TransactionCanceledException') throw e;
    return e.CancellationReasons?.[0]?.Code === 'ConditionalCheckFailed' ? 'req-gone' : 'listing-gone';
  }
  await addLog(`${r.code} ↔ ${l.code}`, 'match', r.itemId);
  return 'ok';
}

/** Match waiting requests for one item to available listings: oldest request first, items already at the point first. */
async function matchItem(itemId, extra = {}) {
  for (let round = 0; round < 10; round++) {
    const [reqs, lists] = await Promise.all([db.queue(`OPENREQ#${itemId}`), db.queue(`AVAIL#${itemId}`)]);
    // The queue index is eventually consistent, so include the item that was just written.
    if (round === 0 && extra.req && !reqs.some((x) => x.code === extra.req.code)) reqs.push(extra.req);
    if (round === 0 && extra.listing && !lists.some((x) => x.code === extra.listing.code)) lists.push(extra.listing);
    reqs.sort((a, b) => a.gsi2sk.localeCompare(b.gsi2sk));
    lists.sort((a, b) => a.gsi2sk.localeCompare(b.gsi2sk));

    let matched = false;
    outer: for (const r of reqs) {
      for (const l of lists) {
        if (l.ownerId === r.ownerId) continue; // never match someone with their own item
        const res = await tryMatch(r, l);
        if (res === 'ok') {
          matched = true;
          break outer;
        }
        if (res === 'req-gone') continue outer;
      }
    }
    if (!matched) return;
  }
}

// ------------------------------- shaping ----------------------------------

function listingStatus(l) {
  if (l.status === 'handedOver') return 'handedOver';
  if (l.matchedTo) return 'reserved';
  return l.received ? 'atPoint' : 'listed';
}

function shapeRequest(r, l) {
  return {
    code: r.code,
    itemId: r.itemId,
    status: r.status,
    note: r.note,
    createdAt: r.createdAt,
    returnCode: r.status === 'returning' ? r.returnCode : undefined,
    helperLabel: l && !l.anonymous && l.alias ? l.alias : null,
    canThank: FULFILLED.includes(r.status) && !r.thanked && !!l && !SYSTEM_OWNERS.includes(l.ownerId),
    thanked: !!r.thanked,
  };
}

const shapeListing = (l) => ({ code: l.code, itemId: l.itemId, condition: l.condition, status: listingStatus(l), matched: !!l.matchedTo, received: !!l.received, createdAt: l.createdAt });

function computeStats(reqs, offs) {
  return {
    fulfilled: reqs.filter((r) => FULFILLED.includes(r.status)).length,
    helpers: new Set(offs.filter((l) => !SYSTEM_OWNERS.includes(l.ownerId)).map((l) => l.ownerId)).size,
    atPoint: offs.filter((l) => l.status === 'available' && l.received).length,
    returned: reqs.filter((r) => r.status === 'returned').length,
    requests: reqs.length,
  };
}

function computeInventory(reqs, offs) {
  const inv = {};
  const get = (id) => (inv[id] ??= { available: 0, atPoint: 0, incoming: 0, waiting: 0, reserved: 0 });
  for (const l of offs) {
    if (l.status !== 'available') continue;
    const x = get(l.itemId);
    if (l.matchedTo) x.reserved++;
    else x.available++;
    if (l.received) x.atPoint++;
    else x.incoming++;
  }
  for (const r of reqs) if (r.status === 'open') get(r.itemId).waiting++;
  return inv;
}

const surveyKey = (sub, year) => hmac(`survey|${sub}|${year}`).toString('hex').slice(0, 24);

// ------------------------------- students ---------------------------------

async function publicSummary() {
  const [meta, reqs, offs] = await Promise.all([getMeta(), db.byType('REQ'), db.byType('OFF')]);
  const inv = computeInventory(reqs, offs);
  const inventory = Object.fromEntries(Object.entries(inv).map(([k, v]) => [k, { available: v.available, waiting: v.waiting }]));
  return { semester: meta.semester, stats: computeStats(reqs, offs), inventory };
}

async function me(user) {
  const year = new Date().getFullYear();
  const [own, notes, survey] = await Promise.all([db.byOwner('OWNER', user.sub), db.byOwner('HELPER', user.sub), db.get(`SURVEY#${year}`, surveyKey(user.sub, year))]);
  const reqs = own.filter((x) => x.type === 'REQ');
  const offs = own.filter((x) => x.type === 'OFF');
  const linked = await Promise.all(reqs.map((r) => (r.listingCode ? db.get(`OFF#${r.listingCode}`) : null)));
  return {
    requests: reqs.map((r, i) => shapeRequest(r, linked[i])),
    listings: offs.map(shapeListing),
    notes: notes.map((n) => ({ id: n.pk.slice(5), text: n.text, itemId: n.itemId, at: n.at })),
    surveyDone: !!survey,
  };
}

async function createRequest(user, body) {
  const itemId = str(body.itemId, 40);
  if (!ITEM_IDS.has(itemId)) throw bad('bad.item');
  const mine = await db.byOwner('OWNER', user.sub);
  if (mine.some((x) => x.type === 'REQ' && x.itemId === itemId && ACTIVE.includes(x.status))) throw conflict('need.errDup');

  const now = Date.now();
  const r = await putWithCode('REQ', (code) => ({
    pk: `REQ#${code}`,
    sk: 'A',
    type: 'REQ',
    code,
    ownerId: user.sub,
    itemId,
    note: str(body.note, 300),
    status: 'open',
    createdAt: now,
    gsi1pk: `OWNER#${user.sub}`,
    gsi1sk: `REQ#${ts(now)}`,
    gsi2pk: `OPENREQ#${itemId}`,
    gsi2sk: ts(now),
    gsi3pk: 'TYPE#REQ',
    gsi3sk: ts(now),
  }));
  await addLog(r.code, 'request', itemId);
  await matchItem(itemId, { req: r });
  return shapeRequest(await db.get(r.pk));
}

async function createListing(user, body) {
  const itemId = str(body.itemId, 40);
  if (!ITEM_IDS.has(itemId)) throw bad('bad.item');
  const condition = CONDITIONS.includes(body.condition) ? body.condition : 'good';
  const anonymous = body.anonymous !== false;
  const l = await putWithCode('OFF', (code) => listingItem(code, { ownerId: user.sub, itemId, condition, anonymous, alias: str(body.alias, 40) }));
  await addLog(l.code, 'listing', itemId);
  await matchItem(itemId, { listing: l });
  return shapeListing(await db.get(l.pk));
}

async function ownRequest(user, code) {
  const r = await db.get(`REQ#${code}`);
  if (!r || r.ownerId !== user.sub) throw bad('coord.err.notFound');
  return r;
}

async function cancelRequest(user, code) {
  const r = await ownRequest(user, code);
  if (!ACTIVE.includes(r.status)) throw conflict('coord.err.done');
  const ops = [
    {
      Update: {
        Key: { pk: r.pk, sk: 'A' },
        UpdateExpression: 'SET #s = :c REMOVE gsi2pk, gsi2sk, listingCode',
        ConditionExpression: '#s = :cur',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: { ':c': 'cancelled', ':cur': r.status },
      },
    },
  ];
  if (r.listingCode) {
    const l = await db.get(`OFF#${r.listingCode}`);
    ops.push({
      Update: {
        Key: { pk: l.pk, sk: 'A' },
        UpdateExpression: 'REMOVE matchedTo SET gsi2pk = :g, gsi2sk = :k',
        ConditionExpression: 'matchedTo = :rc AND #s = :av',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: { ':g': `AVAIL#${l.itemId}`, ':k': `${l.received ? 0 : 1}#${ts(l.createdAt)}`, ':rc': r.code, ':av': 'available' },
      },
    });
  }
  try {
    await db.transact(ops);
  } catch (e) {
    if (db.isConditionFail(e)) throw conflict('coord.err.done');
    throw e;
  }
  await addLog(r.code, 'cancel', r.itemId);
  if (r.listingCode) await matchItem(r.itemId); // the freed item goes to the next person waiting
  return { ok: true };
}

async function startReturn(user, code) {
  const r = await ownRequest(user, code);
  if (r.status !== 'collected') throw conflict('coord.err.done');
  for (let i = 0; i < 6; i++) {
    const retCode = `RET-${randomChars(4)}`;
    const now = Date.now();
    try {
      await db.transact([
        { Put: { Item: { pk: `RET#${retCode}`, sk: 'A', type: 'RET', reqCode: r.code, itemId: r.itemId, gsi3pk: 'TYPE#RET', gsi3sk: ts(now) }, ConditionExpression: 'attribute_not_exists(pk)' } },
        {
          Update: {
            Key: { pk: r.pk, sk: 'A' },
            UpdateExpression: 'SET #s = :ret, returnCode = :rc',
            ConditionExpression: '#s = :col',
            ExpressionAttributeNames: { '#s': 'status' },
            ExpressionAttributeValues: { ':ret': 'returning', ':rc': retCode, ':col': 'collected' },
          },
        },
      ]);
      await addLog(retCode, 'returnStart', r.itemId);
      return { returnCode: retCode };
    } catch (e) {
      if (e?.name !== 'TransactionCanceledException') throw e;
      if (e.CancellationReasons?.[1]?.Code === 'ConditionalCheckFailed') throw conflict('coord.err.done');
    }
  }
  throw new Error('could not allocate code');
}

async function sendThanks(user, code, body) {
  const text = str(body.text, 280);
  if (!text) throw bad('bad.text');
  const r = await ownRequest(user, code);
  if (!FULFILLED.includes(r.status) || r.thanked || !r.listingCode) throw conflict('coord.err.done');
  const l = await db.get(`OFF#${r.listingCode}`);
  if (!l || SYSTEM_OWNERS.includes(l.ownerId)) throw conflict('coord.err.done');
  const now = Date.now();
  const id = randomChars(10);
  try {
    await db.transact([
      {
        Update: {
          Key: { pk: r.pk, sk: 'A' },
          UpdateExpression: 'SET thanked = :t',
          ConditionExpression: 'attribute_not_exists(thanked)',
          ExpressionAttributeValues: { ':t': true },
        },
      },
      // The note records only the helper it is for, never who wrote it.
      { Put: { Item: { pk: `NOTE#${id}`, sk: 'A', type: 'NOTE', text, itemId: r.itemId, at: now, gsi1pk: `HELPER#${l.ownerId}`, gsi1sk: ts(now), gsi3pk: 'TYPE#NOTE', gsi3sk: ts(now) } } },
    ]);
  } catch (e) {
    if (db.isConditionFail(e)) throw conflict('coord.err.done');
    throw e;
  }
  return { ok: true };
}

async function listResources() {
  const items = await db.query({ KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': 'RES' }, ScanIndexForward: false }, 500);
  return items.map(({ sk, title, module, year, type, url, at }) => ({ id: sk, title, module, year, type, url, at }));
}

async function addResource(body) {
  const title = str(body.title, 120);
  const module = str(body.module, 20).toUpperCase();
  const year = str(String(body.year ?? ''), 4);
  const type = body.type === 'paper' ? 'paper' : 'notes';
  const url = str(body.url, 500);
  if (!title || !module) throw bad('res.errRequired');
  try {
    if (new URL(url).protocol !== 'https:') throw 0;
  } catch {
    throw bad('res.errUrl');
  }
  // Deliberately no owner field: sharing is anonymous.
  await db.put({ pk: 'RES', sk: `${ts()}#${randomChars(6)}`, title, module, year, type, url, at: Date.now() });
  return { ok: true };
}

async function submitSurvey(user, body) {
  const a = body.answers;
  if (!Array.isArray(a) || a.length !== 4 || !a.every((x) => Number.isInteger(x) && x >= 1 && x <= 5)) throw bad('survey.incomplete');
  const year = new Date().getFullYear();
  try {
    // Keyed by an HMAC, so answers cannot be linked back to a user id.
    await db.put({ pk: `SURVEY#${year}`, sk: surveyKey(user.sub, year), answers: a, at: Date.now() }, 'attribute_not_exists(pk)');
  } catch (e) {
    if (db.isConditionFail(e)) throw conflict('survey.done');
    throw e;
  }
  return { ok: true };
}

// ------------------------------ coordinator -------------------------------

async function overview() {
  const year = new Date().getFullYear();
  const [meta, reqs, offs, log, surveys] = await Promise.all([
    getMeta(),
    db.byType('REQ'),
    db.byType('OFF'),
    db.query({ KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': 'LOG' }, ScanIndexForward: false, Limit: 200 }, 200),
    db.query({ KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': `SURVEY#${year}` } }),
  ]);
  const avg = [0, 1, 2, 3].map((i) => (surveys.length ? surveys.reduce((s, x) => s + x.answers[i], 0) / surveys.length : 0));
  return {
    semester: meta.semester,
    stats: computeStats(reqs, offs),
    inventory: computeInventory(reqs, offs),
    lifetime: { fulfilled: meta.fulfilled ?? 0, returned: meta.returned ?? 0 },
    archive: meta.archive ?? [],
    survey: { year, n: surveys.length, avg },
    queues: {
      pickup: reqs.filter((r) => r.status === 'ready').map((r) => ({ code: r.code, itemId: r.itemId })),
      drop: offs.filter((l) => l.status === 'available' && !l.received).map((l) => ({ code: l.code, itemId: l.itemId })),
      returns: reqs.filter((r) => r.status === 'returning').map((r) => ({ code: r.returnCode, itemId: r.itemId })),
    },
    log: log.map(({ code, action, itemId, at }) => ({ code, action, itemId, at })),
  };
}

async function processCode(body) {
  const code = str(body.code, 20).toUpperCase();
  await getMeta();

  if (code.startsWith('OFF-')) {
    const l = await db.get(`OFF#${code}`);
    if (!l) throw bad('coord.err.notFound');
    if (l.status !== 'available' || l.received) throw conflict('coord.err.done');
    let updated;
    try {
      updated = (
        await db.update({
          Key: { pk: l.pk, sk: 'A' },
          UpdateExpression: 'SET received = :t',
          ConditionExpression: 'received = :f AND #s = :av',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: { ':t': true, ':f': false, ':av': 'available' },
          ReturnValues: 'ALL_NEW',
        })
      ).Attributes;
    } catch (e) {
      if (db.isConditionFail(e)) throw conflict('coord.err.done');
      throw e;
    }
    await addLog(code, 'dropoff', l.itemId);
    if (updated.matchedTo) {
      await db
        .update({
          Key: { pk: `REQ#${updated.matchedTo}`, sk: 'A' },
          UpdateExpression: 'SET #s = :ready',
          ConditionExpression: '#s = :matched AND listingCode = :lc',
          ExpressionAttributeNames: { '#s': 'status' },
          ExpressionAttributeValues: { ':ready': 'ready', ':matched': 'matched', ':lc': code },
        })
        .catch((e) => {
          if (!db.isConditionFail(e)) throw e;
        });
    } else {
      await db
        .update({
          Key: { pk: l.pk, sk: 'A' },
          UpdateExpression: 'SET gsi2sk = :k',
          ConditionExpression: 'attribute_exists(gsi2pk)',
          ExpressionAttributeValues: { ':k': `0#${ts(l.createdAt)}` },
        })
        .catch((e) => {
          if (!db.isConditionFail(e)) throw e;
        });
      await matchItem(l.itemId);
    }
    return { key: 'coord.ok.dropoff', code };
  }

  if (code.startsWith('REQ-')) {
    const r = await db.get(`REQ#${code}`);
    if (!r) throw bad('coord.err.notFound');
    if (r.status !== 'ready') throw conflict(FULFILLED.includes(r.status) || r.status === 'cancelled' ? 'coord.err.done' : 'coord.err.notReady');
    try {
      await db.transact([
        {
          Update: {
            Key: { pk: r.pk, sk: 'A' },
            UpdateExpression: 'SET #s = :c, collectedAt = :t',
            ConditionExpression: '#s = :ready',
            ExpressionAttributeNames: { '#s': 'status' },
            ExpressionAttributeValues: { ':c': 'collected', ':t': Date.now(), ':ready': 'ready' },
          },
        },
        { Update: { Key: { pk: `OFF#${r.listingCode}`, sk: 'A' }, UpdateExpression: 'SET #s = :h', ExpressionAttributeNames: { '#s': 'status' }, ExpressionAttributeValues: { ':h': 'handedOver' } } },
        { Update: { Key: { pk: 'META', sk: 'STATE' }, UpdateExpression: 'ADD #n :one', ExpressionAttributeNames: { '#n': 'fulfilled' }, ExpressionAttributeValues: { ':one': 1 } } },
      ]);
    } catch (e) {
      if (db.isConditionFail(e)) throw conflict('coord.err.done');
      throw e;
    }
    await addLog(code, 'handover', r.itemId);
    return { key: 'coord.ok.handover', code };
  }

  if (code.startsWith('RET-')) {
    const ret = await db.get(`RET#${code}`);
    if (!ret) throw bad('coord.err.notFound');
    const r = await db.get(`REQ#${ret.reqCode}`);
    if (!r || r.status !== 'returning') throw conflict('coord.err.done');
    let listing;
    for (let i = 0; i < 6 && !listing; i++) {
      const l = listingItem(`OFF-${randomChars(4)}`, { ownerId: 'reuse', itemId: r.itemId, condition: 'good', anonymous: true, alias: '', received: true });
      try {
        await db.transact([
          {
            Update: {
              Key: { pk: r.pk, sk: 'A' },
              UpdateExpression: 'SET #s = :rd',
              ConditionExpression: '#s = :ret',
              ExpressionAttributeNames: { '#s': 'status' },
              ExpressionAttributeValues: { ':rd': 'returned', ':ret': 'returning' },
            },
          },
          { Put: { Item: l, ConditionExpression: 'attribute_not_exists(pk)' } },
          { Update: { Key: { pk: 'META', sk: 'STATE' }, UpdateExpression: 'ADD #n :one', ExpressionAttributeNames: { '#n': 'returned' }, ExpressionAttributeValues: { ':one': 1 } } },
        ]);
        listing = l;
      } catch (e) {
        if (e?.name !== 'TransactionCanceledException') throw e;
        if (e.CancellationReasons?.[0]?.Code === 'ConditionalCheckFailed') throw conflict('coord.err.done');
      }
    }
    await addLog(code, 'return', r.itemId);
    await matchItem(r.itemId, { listing });
    return { key: 'coord.ok.return', code };
  }

  throw bad('coord.err.notFound');
}

async function addWalkIn(body) {
  const itemId = str(body.itemId, 40);
  if (!ITEM_IDS.has(itemId)) throw bad('bad.item');
  const condition = CONDITIONS.includes(body.condition) ? body.condition : 'good';
  const l = await putWithCode('OFF', (code) => listingItem(code, { ownerId: 'walkin', itemId, condition, anonymous: true, alias: '', received: true }));
  await addLog(l.code, 'dropoff', itemId);
  await matchItem(itemId, { listing: l });
  return { code: l.code };
}

async function endSemester() {
  const meta = await getMeta();
  const [reqs, offs, rets, notes, log] = await Promise.all([
    db.byType('REQ'),
    db.byType('OFF'),
    db.byType('RET'),
    db.byType('NOTE'),
    db.query({ KeyConditionExpression: 'pk = :p', ExpressionAttributeValues: { ':p': 'LOG' }, ProjectionExpression: 'pk, sk' }),
  ]);
  const s = computeStats(reqs, offs);
  await db.batchDelete([...reqs, ...offs, ...rets, ...notes, ...log].map(({ pk, sk }) => ({ pk, sk })));
  const entry = { semester: meta.semester, endedAt: Date.now(), fulfilled: s.fulfilled, helpers: s.helpers, returned: s.returned, requests: s.requests };
  await db.update({
    Key: { pk: 'META', sk: 'STATE' },
    UpdateExpression: 'SET #ar = list_append(:e, #ar), #sem = :s, #st = :t',
    ExpressionAttributeNames: { '#ar': 'archive', '#sem': 'semester', '#st': 'startedAt' },
    ExpressionAttributeValues: { ':e': [entry], ':s': semesterLabel(), ':t': Date.now() },
  });
  return { ok: true };
}

// ------------------------------- routing ----------------------------------

const ROUTES = [
  ['GET', /^\/config$/, null, () => ({ suffixes: SUFFIXES.includes('*') ? [] : SUFFIXES })],
  ['POST', /^\/auth\/login$/, null, (_u, b) => login(b)],
  ['GET', /^\/public$/, 'any', () => publicSummary()],
  ['GET', /^\/me$/, 'student', (u) => me(u)],
  ['POST', /^\/requests$/, 'student', (u, b) => createRequest(u, b)],
  ['POST', /^\/requests\/(REQ-[A-Z0-9]{4})\/cancel$/, 'student', (u, _b, m) => cancelRequest(u, m[1])],
  ['POST', /^\/requests\/(REQ-[A-Z0-9]{4})\/return$/, 'student', (u, _b, m) => startReturn(u, m[1])],
  ['POST', /^\/requests\/(REQ-[A-Z0-9]{4})\/thanks$/, 'student', (u, b, m) => sendThanks(u, m[1], b)],
  ['POST', /^\/listings$/, 'student', (u, b) => createListing(u, b)],
  ['GET', /^\/resources$/, 'any', () => listResources()],
  ['POST', /^\/resources$/, 'student', (_u, b) => addResource(b)],
  ['POST', /^\/survey$/, 'student', (u, b) => submitSurvey(u, b)],
  ['GET', /^\/coord\/overview$/, 'coordinator', () => overview()],
  ['POST', /^\/coord\/process$/, 'coordinator', (_u, b) => processCode(b)],
  ['POST', /^\/coord\/walkin$/, 'coordinator', (_u, b) => addWalkIn(b)],
  ['POST', /^\/coord\/end-semester$/, 'coordinator', () => endSemester()],
];

const json = (statusCode, body) => ({
  statusCode,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});

export async function handler(event) {
  try {
    if (!SECRET) throw new Error('TOKEN_SECRET not configured');
    const method = event.requestContext?.http?.method || 'GET';
    const path = (event.rawPath || '/').replace(/^\/api(?=\/|$)/, '') || '/';

    let body = {};
    if (event.body) {
      const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body;
      if (raw.length > 10_000) throw bad('bad.size');
      try {
        body = JSON.parse(raw) ?? {};
      } catch {
        throw bad('bad.json');
      }
    }

    for (const [m, re, role, fn] of ROUTES) {
      const match = method === m && path.match(re);
      if (!match) continue;
      let user = null;
      if (role) {
        user = verifyToken(event.headers?.authorization);
        if (role !== 'any' && user.role !== role) throw new ApiError(401, 'auth.role');
      }
      return json(200, await fn(user, body, match));
    }
    throw bad('bad.route');
  } catch (e) {
    if (e instanceof ApiError) return json(e.status, { error: e.key });
    console.error(e);
    return json(500, { error: 'server' });
  }
}
