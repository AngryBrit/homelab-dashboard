// The app version comes from package.json, so there's one place to change it.
// APP_REVISION is the git commit the image was built from (set by CI), which
// tells apart images built from main between releases.
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const version = pkg.version;
export const revision = (process.env.APP_REVISION || '').trim().slice(0, 7);
