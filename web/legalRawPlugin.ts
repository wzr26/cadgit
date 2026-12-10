import {readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Plugin} from 'vite';

/* Thu muc web/ (file plugin nam ngay trong do). */
const webDir =
  typeof __dirname === 'string' ? __dirname : dirname(fileURLToPath(import.meta.url));

/**
 * Doc van ban phap ly o legal/ (ngoai root web) thanh module ?raw (P8-04).
 *
 * Import thuong khong vuot duoc root; plugin nay giai quyet bang doc file
 * truc tiep, dung cho dev, build va vitest (khai bao o ca hai config).
 * Dung mot nguon that: legal/*.md.
 */
export function legalRawPlugin(): Plugin {
  const root = resolve(webDir, '..');
  const files: Record<string, string> = {
    '\0legal-terms': resolve(root, 'legal/terms.md'),
    '\0legal-privacy': resolve(root, 'legal/privacy.md'),
  };
  return {
    name: 'cadgit-legal-raw',
    resolveId(id) {
      if (id === 'legal-terms' || id === 'legal-privacy') {
        return `\0${id}`;
      }
      return null;
    },
    load(id) {
      const path = files[id];
      if (path === undefined) return null;
      return `export default ${JSON.stringify(readFileSync(path, 'utf8'))};`;
    },
  };
}
