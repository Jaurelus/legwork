// Stores the resume a person uploads on the Profile tab. It stays on this computer, in applications/.
import fs from 'node:fs';
import path from 'node:path';
import { UserError } from './detect.js';

export const MAX_RESUME_BYTES = 10 * 1024 * 1024;
// The first bytes of each accepted format, so a renamed file of another kind is refused.
const KINDS = { '.pdf': [0x25, 0x50, 0x44, 0x46], '.docx': [0x50, 0x4b], '.doc': [0xd0, 0xcf, 0x11, 0xe0] };

/** Save the file and return its full path. The name is kept (employers see it) but stripped of anything path-like. */
export function saveResume(dir, name, data) {
  const base = String(name || '').split(/[\\/]/).pop();
  const ext = path.extname(base).toLowerCase();
  const magic = KINDS[ext];
  if (!magic || !magic.every((byte, i) => data[i] === byte)) throw new UserError('Upload your resume as a PDF or Word file.');
  const stem = base.slice(0, -ext.length).replace(/[^A-Za-z0-9 _-]+/g, '').trim().slice(0, 80) || 'resume';
  fs.mkdirSync(dir, { recursive: true });
  const file = path.resolve(dir, `${stem}${ext}`);
  fs.writeFileSync(file, data);
  return file;
}
