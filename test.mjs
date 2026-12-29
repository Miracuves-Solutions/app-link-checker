import assert from 'node:assert/strict';
import { wild, checkApple, checkAndroid, cleanDomain, appleFile, androidFile, fromGoogle } from './check.js';
const levels = r => r.map(x => x.level), has = (r, l, re) => assert.ok(r.some(x => x.level === l && re.test(x.text)), `${l} ${re} not in ${JSON.stringify(r)}`), clean = r => assert.ok(!levels(r).includes('bad'), JSON.stringify(r));
const U = p => new URL(p, 'https://example.com');

for (const [p, s, e] of [['*', '', true], ['/buy/*', '/buy/', true], ['/buy/*', '/buy/a/b', true], ['/buy/*', '/buy', false], ['????', '1234', true], ['????', '123', false], ['?*', '', false], ['?*', 'a', true], ['/a*c*e', '/abcde', true], ['/a*c*f', '/abcde', false], ['', '', true], ['/a.b', '/axb', false]]) assert.equal(wild(p, s), e, `${p} ${s}`);
assert.equal(wild('/BUY', '/buy', false), true);
const t0 = Date.now(); wild('*a'.repeat(60) + 'b', 'a'.repeat(20000)); assert.ok(Date.now() - t0 < 1500, 'pattern matching must stay fast');

const ID = 'ABCDE12345.com.example.app'; // the example from Apple's documentation
const apple = JSON.stringify({ applinks: { details: [{ appIDs: [ID, 'ABCDE12345.com.example.app2'], components: [{ '#': 'no_universal_links', exclude: true }, { '/': '/buy/*' }, { '/': '/help/website/*', exclude: true }, { '/': '/help/*', '?': { articleNumber: '????' } }] }] }, webcredentials: { apps: [ID] } });
const A = p => checkApple(apple, { appId: ID, url: U(p) });
clean(A('/buy/shoes')); has(A('/buy/shoes'), 'ok', /should open/); has(A('/buy/shoes#no_universal_links'), 'warn', /excluded/); has(A('/help/website/x?articleNumber=1234'), 'warn', /excluded/); has(A('/help/x?articleNumber=1234'), 'ok', /should open/); has(A('/help/x?articleNumber=12345'), 'bad', /matches no rule/); has(A('/help/x'), 'bad', /matches no rule/); has(A('/'), 'bad', /matches no rule/);
has(checkApple(apple, { appId: 'ABCDE12345.com.other' }), 'bad', /is not in the file/); has(checkApple(apple, { appId: 'ABCDE12345.com.Example.app' }), 'bad', /capital letters/);
has(checkApple('<!doctype html>'), 'bad', /web page/); has(checkApple(''), 'bad', /Paste/); has(checkApple('{"applinks":{},}'), 'bad', /not valid JSON/); has(checkApple('[]'), 'bad', /object/); has(checkApple('null'), 'bad', /object/); has(checkApple('{}'), 'bad', /missing/);
has(checkApple('{"applinks":{"details":{}}}'), 'bad', /must be a list/); has(checkApple('{"applinks":{"details":[null]}}', { url: U('/') }), 'bad', /object/); has(checkApple('{"applinks":{"details":[{"appID":"com.example.app","components":[{"/":5}]}]}}', { url: U('/') }), 'bad', /valid app ID/);
const old = JSON.stringify({ applinks: { apps: [], details: [{ appID: ID, paths: ['NOT /admin/*', '/*'] }] } }); has(checkApple(old, { url: U('/a') }), 'warn', /older/); has(checkApple(old, { url: U('/a') }), 'ok', /should open/); has(checkApple(old, { url: U('/admin/x') }), 'warn', /excluded/);
const ci = JSON.stringify({ applinks: { details: [{ appIDs: [ID], components: [{ '/': '/Buy/*' }], defaults: { caseSensitive: false } }] } }); has(checkApple(ci, { url: U('/buy/x') }), 'ok', /should open/);
const enc = v => JSON.stringify({ applinks: { details: [{ appIDs: [ID], components: [{ '/': '/caf\u00e9', percentEncoded: v }] }] } }); has(checkApple(enc(false), { url: U('/caf\u00e9') }), 'ok', /should open/); has(checkApple(enc(true), { url: U('/caf\u00e9') }), 'bad', /matches no rule/);
has(checkApple(apple.replace('true', '"true"'), {}), 'bad', /true or false/);

const FP = '14:6D:E9:83:C5:73:06:50:D8:EE:B9:95:2F:34:FC:64:16:A0:83:42:E6:1D:BE:A8:8A:04:96:B2:3F:CF:44:E5';
const and = androidFile('com.example', [FP]); clean(checkAndroid(and, { pkg: 'com.example', print: FP.toLowerCase() }));
has(checkAndroid(and, { pkg: 'com.exampl' }), 'bad', /not in the file/); has(checkAndroid(and, { print: FP.replace('14', '15') }), 'bad', /Play App Signing/); has(checkAndroid(and, { print: 'abc' }), 'bad', /not a SHA-256/); has(checkAndroid(and.replaceAll(FP, FP.toLowerCase())), 'bad', /small letters/); has(checkAndroid(androidFile('', [])), 'bad', /32 pairs/);
for (const x of ['{}', '[]', 'null', '[null]', '[{}]', '[{"relation":["x"]}]', '[{"relation":[],"target":{}}]', '<html>', '']) assert.ok(levels(checkAndroid(x)).includes('bad'), x);
clean(checkApple(appleFile('ABCDE12345.com.a.b', '/x/*'), { url: U('/x/1') }));
clean(checkAndroid(fromGoogle({ statements: [{ target: { androidApp: { packageName: 'com.example', certificate: { sha256Fingerprint: FP } } } }] }), { pkg: 'com.example', print: FP })); assert.equal(fromGoogle({}), '[]');
assert.equal(cleanDomain(' https://WWW.Example.com/a?b '), 'www.example.com'); for (const x of ['', 'localhost', 'a b.com', 'javascript:alert(1)', '-a.com', 'x@y.com']) assert.equal(cleanDomain(x), null, x);
console.log('links: all tests passed');
