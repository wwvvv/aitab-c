import assert from 'node:assert/strict';
import test from 'node:test';
import {resumeCreatorLogin} from '../src/browser/creator-return.mjs';

const origin = 'https://example.test';
function attempt(destination, query = '?login=creator') {
  const navigations = [];
  const location = {href: origin + '/' + query, replace: url => navigations.push(url)};
  const data = new Map([['aitab-creator-return', destination]]);
  resumeCreatorLogin(location, {getItem: key => data.get(key), removeItem: key => data.delete(key)});
  return {navigations, retained: data.size};
}

test('creator login preserves same-origin creator paths, query strings and fragments', () => {
  for (const dest of ['/creator/#/apps/example.counter/upload', origin + '/creator/preview/abc?lang=zh#ticket']) {
    assert.deepEqual(attempt(dest), {navigations: [new URL(dest, origin).href], retained: 0});
  }
  assert.deepEqual(attempt('/creator/', '?login=other'), {navigations: [], retained: 1});
});

test('creator login discards invalid destinations without navigating', () => {
  for (const dest of ['//elsewhere.test/creator/', '/creator2/', '/dashboard/', '/creator/../dashboard/', '/creator/%2e%2e/open/', '/creator/%252f', '/creator/%5c', 'javascript:alert(1)', 'blob:' + origin + '/creator/x', 'https://user@example.test/creator/', 'http://example.test/creator/', origin + ':444/creator/', 'https://[']) {
    assert.deepEqual(attempt(dest), {navigations: [], retained: 0}, dest);
  }
});
