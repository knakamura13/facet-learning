// Loads the content and rules block of index.html on its own, so the checks test what the page runs.
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const block = html.match(/<script id="core">([\s\S]*?)<\/script>/)[1];
export const Core = new Function(`${block}\nreturn Core;`)();
