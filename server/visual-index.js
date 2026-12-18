import { readFileSync } from 'node:fs';
import { visualVersion } from '../shared/visual-card.js';

export function readVisualIndex(filename) {
  try {
    const source = readFileSync(filename, 'utf8');
    const index = JSON.parse(source);
    if (index.version !== visualVersion || !Array.isArray(index.entries) || !index.entries.length) {
      throw new Error('Unsupported visual index');
    }
    return source;
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Could not load the visual card index.', error.code ?? error.name);
    return null;
  }
}
