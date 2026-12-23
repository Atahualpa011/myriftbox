const releaseOrder = ['OGN', 'OGS', 'SFD', 'UNL', 'VEN', 'RAD', 'LGC'];
const positions = new Map(releaseOrder.map((code, index) => [code, index]));
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function bySet(a, b) {
  return (positions.get(a.setCode) ?? releaseOrder.length) - (positions.get(b.setCode) ?? releaseOrder.length)
    || collator.compare(a.setCode, b.setCode) || collator.compare(a.number, b.number) || collator.compare(a.name, b.name);
}
