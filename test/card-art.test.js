import assert from 'node:assert/strict';
import test from 'node:test';
import { cardArtLoader } from '../server/card-art.js';

test('full card images use only approved artwork, deduplicate requests and validate the response', async () => {
  const source = 'https://cmsassets.rgpub.io/sanity/images/project/dataset/abcdef-744x1039.png?accountingTag=RB&untrusted=1';
  const sample = Buffer.from('RIFF1234WEBPimage');
  const calls = [];
  const load = cardArtLoader(id => {
    if (id === 'elsewhere') return { imageUrl: source.replace('cmsassets.rgpub.io', 'example.test') };
    return { imageUrl: source, landscape: id === 'horizontal' };
  }, async (url, request) => {
    calls.push(new URL(url));
    assert.equal(request.redirect, 'error');
    const body = url.includes('or=90') ? 'not a WebP image' : sample;
    return new Response(body, { headers: { 'Content-Type': 'image/webp' } });
  });
  assert.equal(await load('elsewhere'), null);
  const [first, second] = await Promise.all([load('portrait'), load('portrait')]);
  assert.deepEqual(first, sample);
  assert.equal(second, first);
  assert.equal(await load('portrait'), first);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].searchParams.get('w'), '720');
  assert.equal(calls[0].searchParams.get('untrusted'), null);
  assert.equal(await load('horizontal'), null);
  assert.equal(calls[1].searchParams.get('or'), '90');
});
