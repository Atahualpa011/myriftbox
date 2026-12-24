const maxImage = 320_000;
const maxCache = 8_000_000;
const day = 86_400_000;

function fullImageUrl({ imageUrl, landscape } = {}) {
  const url = URL.parse(imageUrl ?? '');
  if (url?.origin !== 'https://cmsassets.rgpub.io' || url.username || url.password) return null;
  const shape = url.pathname.match(/^\/sanity\/images\/[\w-]+\/[\w-]+\/[a-f0-9]+-(\d+)x(\d+)\.(?:png|jpe?g|webp)$/i);
  if (!shape) return null;
  const tag = url.searchParams.get('accountingTag');
  url.search = new URLSearchParams({ w: landscape ? '940' : '720', fit: 'max', fm: 'webp', q: '86' });
  if (tag === 'RB') url.searchParams.set('accountingTag', tag);
  if (landscape && Number(shape[1]) < Number(shape[2])) url.searchParams.set('or', '90');
  url.hash = '';
  return url.href;
}

async function downloadImage(url, request) {
  try {
    const response = await request(url, {
      redirect: 'error', signal: AbortSignal.timeout(4500),
      headers: { Accept: 'image/webp', 'User-Agent': 'MyRiftBox (https://github.com/Atahualpa011/myriftbox)' },
    });
    if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/webp'
      || Number(response.headers.get('content-length')) > maxImage) {
      await response.body?.cancel();
      return null;
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > maxImage) return null;
      chunks.push(chunk);
    }
    const image = Buffer.concat(chunks, size);
    return image.length > 12 && image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP'
      ? image : null;
  } catch {
    return null;
  }
}

export function cardArtLoader(artwork, request = fetch) {
  const saved = new Map();
  const inFlight = new Map();
  let used = 0;
  return async id => {
    const url = fullImageUrl(artwork(id));
    if (!url) return null;
    const cached = saved.get(url);
    if (cached) {
      saved.delete(url);
      used -= cached.image.length;
      if (cached.until > Date.now()) {
        saved.set(url, cached);
        used += cached.image.length;
        return cached.image;
      }
    }
    if (inFlight.has(url)) return inFlight.get(url);
    if (inFlight.size >= 4) return null;
    const task = downloadImage(url, request).then(image => {
      if (!image) return null;
      while (used + image.length > maxCache) {
        const oldest = saved.keys().next().value;
        used -= saved.get(oldest).image.length;
        saved.delete(oldest);
      }
      saved.set(url, { image, until: Date.now() + day });
      used += image.length;
      return image;
    }).finally(() => inFlight.delete(url));
    inFlight.set(url, task);
    return task;
  };
}
