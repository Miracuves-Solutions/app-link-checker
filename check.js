// Checks the two website files that let links open in an app:
//   iPhone:  /.well-known/apple-app-site-association
//   Android: /.well-known/assetlinks.json
// Works in the browser and in Node. Nothing here uses the network.

const ALL_URLS = 'delegate_permission/common.handle_all_urls';
const APP_ID = /^[A-Z0-9]{10}\.[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
const PRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const ok = text => ({ level: 'ok', text });
const warn = text => ({ level: 'warn', text });
const bad = text => ({ level: 'bad', text });

export function cleanDomain(value) {
  const host = String(value).trim().replace(/^https?:\/\//i, '').split(/[/?#]/)[0].toLowerCase();
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(host) ? host : null;
}

function parse(text, name) {
  if (!text.trim()) return { error: bad(`Paste the contents of ${name} first.`) };
  if (/^\s*</.test(text)) return { error: bad('This is a web page, not JSON. Your server probably returns an error page or a redirect at this address.') };
  try { return { json: JSON.parse(text.replace(/^\uFEFF/, '')) }; }
  catch (e) { return { error: bad(`This is not valid JSON. ${e.message}`) }; }
}

// Apple wildcards: * is zero or more characters, ? is exactly one.
// Matched without a regular expression, so an unusual pattern cannot freeze the page.
export function wild(pattern, value, caseSensitive = true) {
  const p = caseSensitive ? pattern : pattern.toLowerCase(), s = caseSensitive ? value : value.toLowerCase();
  let i = 0, j = 0, star = -1, mark = 0;
  while (j < s.length) {
    if (i < p.length && p[i] === '*') { star = i++; mark = j; }
    else if (i < p.length && (p[i] === '?' || p[i] === s[j])) { i++; j++; }
    else if (star >= 0) { i = star + 1; j = ++mark; }
    else return false;
  }
  while (p[i] === '*') i++;
  return i === p.length;
}

function matches(c, url, defaults) {
  const cs = c.caseSensitive ?? defaults.caseSensitive ?? true;
  const encoded = c.percentEncoded ?? defaults.percentEncoded ?? true;
  const part = s => { if (encoded) return s; try { return decodeURIComponent(s); } catch { return s; } };
  if (c['/'] !== undefined && !wild(c['/'], part(url.pathname), cs)) return false;
  if (c['#'] !== undefined && !wild(c['#'], part(url.hash.slice(1)), cs)) return false;
  const q = c['?'];
  if (typeof q === 'string') return wild(q, part(url.search.slice(1)), cs);
  if (isObj(q)) return Object.entries(q).every(([k, v]) => { const all = url.searchParams.getAll(k); return all.length > 0 && all.every(x => wild(v, x, cs)); });
  return true;
}

// Returns 'opens', 'excluded' or 'none' for one entry of applinks.details. The first match wins.
function route(detail, url) {
  if (Array.isArray(detail.components)) {
    const hit = detail.components.find(c => isObj(c) && matches(c, url, isObj(detail.defaults) ? detail.defaults : {}));
    return !hit ? 'none' : hit.exclude === true ? 'excluded' : 'opens';
  }
  for (const p of Array.isArray(detail.paths) ? detail.paths : []) {
    if (typeof p !== 'string') continue;
    const not = p.startsWith('NOT ');
    if (wild(not ? p.slice(4).trim() : p, url.pathname)) return not ? 'excluded' : 'opens';
  }
  return 'none';
}

export function checkApple(text, { appId = '', url = '' } = {}) {
  const { json, error } = parse(text, 'apple-app-site-association');
  if (error) return [error];
  if (!isObj(json)) return [bad('The file must be a JSON object that starts with { and contains "applinks".')];
  if (!isObj(json.applinks)) return [bad('"applinks" is missing, so no web link will open the app.')];
  const out = [ok('The file is valid JSON and has an "applinks" section.')];
  let { details } = json.applinks;
  if (!Array.isArray(details)) return [...out, bad('"applinks.details" must be a list, written with [ ].')];
  if (!details.length) return [...out, bad('"applinks.details" is empty, so no app is linked.')];

  const ids = [];
  let broken = false;
  details.forEach((d, n) => {
    const at = `Entry ${n + 1}`;
    if (!isObj(d)) { out.push(bad(`${at} must be an object.`)); broken = true; return; }
    const mine = Array.isArray(d.appIDs) ? d.appIDs : d.appID !== undefined ? [d.appID] : [];
    if (!mine.length) out.push(bad(`${at} has no "appIDs".`));
    for (const id of mine) {
      if (typeof id !== 'string' || !APP_ID.test(id)) out.push(bad(`${at}: "${String(id)}" is not a valid app ID. It should be the 10-character prefix, a dot, then the bundle ID, such as ABCDE12345.com.example.app.`));
      else ids.push(id);
    }
    if (Array.isArray(d.components)) {
      if (!d.components.length) out.push(bad(`${at}: "components" is empty, so no address is matched.`));
      d.components.forEach((c, m) => {
        const where = `${at}, component ${m + 1}`;
        if (!isObj(c)) { out.push(bad(`${where} must be an object.`)); broken = true; return; }
        const extra = Object.keys(c).filter(k => !['/', '?', '#', 'exclude', 'comment', 'caseSensitive', 'percentEncoded'].includes(k));
        if (extra.length) out.push(warn(`${where} has a key Apple does not list: ${extra.join(', ')}.`));
        for (const k of ['/', '#']) if (c[k] !== undefined && typeof c[k] !== 'string') { out.push(bad(`${where}: "${k}" must be text.`)); broken = true; }
        if (c['?'] !== undefined && typeof c['?'] !== 'string' && !(isObj(c['?']) && Object.values(c['?']).every(v => typeof v === 'string'))) { out.push(bad(`${where}: "?" must be text, or names with text values.`)); broken = true; }
        for (const k of ['exclude', 'caseSensitive', 'percentEncoded']) if (c[k] !== undefined && typeof c[k] !== 'boolean') { out.push(bad(`${where}: "${k}" must be true or false, without quotes.`)); broken = true; }
        if (typeof c['/'] === 'string' && c['/'] && !/^[/*?$]/.test(c['/'])) out.push(warn(`${where}: the path "${c['/']}" does not start with /, so it may never match.`));
      });
    } else if (Array.isArray(d.paths)) out.push(warn(`${at} uses the older "paths" format. It is meant for iOS 12 and earlier. Use "components" for current versions.`));
    else out.push(bad(`${at} has no "components", so it does not say which addresses open the app.`));
  });

  if (ids.length) out.push(ok(`${ids.length === 1 ? 'App' : 'Apps'} found: ${[...new Set(ids)].join(', ')}.`));
  const want = appId.trim();
  if (want) out.push(ids.includes(want) ? ok('Your app ID is in the file.') : bad(ids.some(i => i.toLowerCase() === want.toLowerCase()) ? 'Your app ID is in the file, but the capital letters differ.' : `Your app ID, ${want}, is not in the file.`));

  if (url && !broken) {
    if (/\$\(/.test(text)) out.push(warn('This file uses substitution variables such as $(lang), so this tool cannot test your sample address.'));
    else {
      const list = details.filter(d => !want || (d.appIDs ?? [d.appID]).includes(want));
      const res = list.map(d => route(d, url)).find(r => r !== 'none');
      out.push(res === 'opens' ? ok(`${url.pathname}${url.search}${url.hash} should open in the app.`) : res === 'excluded' ? warn(`${url.pathname}${url.search}${url.hash} is excluded by a rule, so it opens in the browser.`) : bad(`${url.pathname}${url.search}${url.hash} matches no rule, so it opens in the browser.`));
    }
  }
  return out;
}

export function checkAndroid(text, { pkg = '', print = '' } = {}) {
  const { json, error } = parse(text, 'assetlinks.json');
  if (error) return [error];
  if (!Array.isArray(json)) return [bad('The file must be a list that starts with [ and ends with ].')];
  if (!json.length) return [bad('The list is empty, so no app is linked.')];
  const out = [ok('The file is valid JSON and is a list.')];
  const apps = new Map();
  json.forEach((s, n) => {
    const at = `Entry ${n + 1}`;
    if (!isObj(s)) return out.push(bad(`${at} must be an object.`));
    if (s.include !== undefined) return out.push(warn(`${at} points to another file, which this tool does not open.`));
    if (!Array.isArray(s.relation)) return out.push(bad(`${at}: "relation" must be a list.`));
    if (!isObj(s.target)) return out.push(bad(`${at} has no "target".`));
    if (!s.relation.includes(ALL_URLS) || s.target.namespace !== 'android_app') return; // valid, but for another purpose
    const name = s.target.package_name, prints = s.target.sha256_cert_fingerprints;
    if (typeof name !== 'string' || !PACKAGE.test(name)) return out.push(bad(`${at}: "package_name" is missing or not valid. It looks like com.example.app.`));
    if (!Array.isArray(prints) || !prints.length) return out.push(bad(`${at}: "sha256_cert_fingerprints" must be a list with at least one fingerprint.`));
    const good = apps.get(name) ?? [];
    for (const f of prints) {
      if (typeof f === 'string' && PRINT.test(f)) good.push(f);
      else if (typeof f === 'string' && PRINT.test(f.toUpperCase())) { good.push(f.toUpperCase()); out.push(bad(`${at}: a fingerprint uses small letters. Google asks for capital letters.`)); }
      else out.push(bad(`${at}: a fingerprint is not a SHA-256 value. It should be 32 pairs of characters, separated by colons.`));
    }
    apps.set(name, good);
  });
  if (!apps.size) return [...out, bad(`No Android app may open links. An entry needs the relation "${ALL_URLS}" and the namespace "android_app".`)];
  out.push(ok(`${apps.size === 1 ? 'App' : 'Apps'} found: ${[...apps.keys()].join(', ')}.`));
  const p = pkg.trim(), f = print.trim().toUpperCase();
  if (p) out.push(apps.has(p) ? ok('Your package name is in the file.') : bad(`Your package name, ${p}, is not in the file.`));
  if (f) {
    if (!PRINT.test(f)) out.push(bad('The fingerprint you entered is not a SHA-256 value.'));
    else out.push((p ? apps.get(p) ?? [] : [...apps.values()].flat()).includes(f) ? ok('Your fingerprint is in the file.') : bad('Your fingerprint is not in the file. If you use Play App Signing, copy the one shown in Play Console, not the one from your own keystore.'));
  }
  return out;
}

export const appleFile = (appId, path = '/*') => JSON.stringify({ applinks: { details: [{ appIDs: [appId || 'ABCDE12345.com.example.app'], components: [{ '/': path }] }] } }, null, 2);
export const androidFile = (pkg, prints) => JSON.stringify([{ relation: [ALL_URLS], target: { namespace: 'android_app', package_name: pkg || 'com.example.app', sha256_cert_fingerprints: prints.length ? prints : ['PASTE YOUR SHA-256 FINGERPRINT HERE'] } }], null, 2);

// Turns the answer of Google's Digital Asset Links service back into the layout of assetlinks.json.
export function fromGoogle(answer) {
  const apps = {};
  for (const s of answer.statements ?? []) {
    const a = s.target?.androidApp;
    if (a?.packageName && a.certificate?.sha256Fingerprint) (apps[a.packageName] ??= []).push(a.certificate.sha256Fingerprint);
  }
  return JSON.stringify(Object.entries(apps).map(([p, f]) => JSON.parse(androidFile(p, f))[0]), null, 2);
}
