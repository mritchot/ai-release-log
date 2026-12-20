/** The Workers runtime's own modules, as much as the entry module needs
 *  under Node. Import this, then load `src/index.ts` with `await import`. */
import { registerHooks } from 'node:module';

const RUNTIME = {
  'cloudflare:workers': 'export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }',
  'cloudflare:email': 'export class EmailMessage { constructor(from, to, raw) { this.from = from; this.to = to; this.raw = raw; } }',
};
registerHooks({ resolve: (specifier, context, next) => (specifier in RUNTIME ? { url: `data:text/javascript,${encodeURIComponent(RUNTIME[specifier])}`, shortCircuit: true } : next(specifier, context)) });
