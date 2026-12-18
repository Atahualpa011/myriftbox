export function collectorNumber(setCode, input) {
  if (typeof input !== 'string' || input.trim().length > 32) return null;
  let value = input.toUpperCase().trim().replace(/^◆\s*/, '').split('/')[0].trim();
  if (value.startsWith(setCode) && /^[\s·•:-]/.test(value.slice(setCode.length))) {
    value = value.slice(setCode.length).replace(/^[\s·•:-]+/, '');
  }
  value = value.replace(/^#/, '').replace(/\s+/g, '');
  if (!/^[A-Z]{0,3}\d{1,5}[A-Z]{0,3}\*?$/.test(value) || !/[1-9]/.test(value)) return null;
  return value.replace(/^\d+/, part => String(Number(part)).padStart(3, '0'));
}
