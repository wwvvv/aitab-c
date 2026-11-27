import test from 'node:test';
import assert from 'node:assert/strict';
import {setCommonHeaders, handleHeadRequest} from '../functions/file/fileTools.js';

test('GET and HEAD override upstream cache policy on user files', () => {
  const headers = new Headers({'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400'});
  setCommonHeaders(headers, 'a.png', 'image/png');
  assert.equal(headers.get('Cache-Control'), 'no-store');

  const head = handleHeadRequest(headers, '"etag"');
  assert.equal(head.headers.get('Cache-Control'), 'no-store');
  assert.equal(head.headers.get('ETag'), '"etag"');
});
