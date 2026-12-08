'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const exec = require('node:util').promisify(execFile);

async function optimizeRoutineCovers(directory) {
  let saved = 0;
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.jpg')) continue;
    const original = path.join(directory, entry.name);
    const temporary = original + '.optimized.jpg';
    try {
      await exec('ffmpeg', ['-v', 'error', '-y', '-threads', '1', '-filter_threads', '1',
        '-i', original, '-frames:v', '1', '-vf',
        "scale=w='min(iw,960)':h='min(ih,960)':force_original_aspect_ratio=decrease",
        '-q:v', '3', '-update', '1', temporary], { timeout: 30000 });
      const [before, after] = await Promise.all([fs.stat(original), fs.stat(temporary)]);
      if (after.size < before.size) {
        await fs.rename(temporary, original);
        saved += before.size - after.size;
      }
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }
  console.log('Routine cover bytes saved: ' + saved);
  return saved;
}

module.exports = { optimizeRoutineCovers };
