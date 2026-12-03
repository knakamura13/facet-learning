import { z } from 'zod';

// Zod compiles object parsers with `new Function` unless told not to, and probes for it when each
// object schema is built. The app's CSP has no 'unsafe-eval', so in the browser that probe is a
// CSP violation on every page that loads the content schemas. Off before any schema is built.
z.config({ jitless: true });

export { z };
