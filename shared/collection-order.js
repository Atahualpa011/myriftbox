const releaseOrder = ['OGN', 'OGS', 'SFD', 'UNL', 'VEN', 'RAD', 'LGC'];
const positions = new Map(releaseOrder.map((code, index) => [code, index]));
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function compareSetRelease(a, b) {
  return (positions.get(a) ?? releaseOrder.length) - (positions.get(b) ?? releaseOrder.length);
}

export function bySet(a, b) {
  return compareSetRelease(a.setCode, b.setCode)
    || collator.compare(a.setCode, b.setCode) || collator.compare(a.number, b.number) || collator.compare(a.name, b.name);
}
