/** Reads Capture the way any agent does: through its own local, read-only server, under a grant the person gave. */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const PAGE = 100;

export async function openCapture({ command, args, env }) {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...env } });
  const waiting = new Map(); let n = 0;
  createInterface({ input: child.stdout }).on('line', (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); waiting.delete(m.id); });
  const ask = (method, params) => new Promise((ok, no) => {
    const id = ++n; waiting.set(id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result)));
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  child.on('exit', () => { for (const f of waiting.values()) f({ error: { message: 'Capture stopped answering' } }); });
  await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'presence-work', version: '1' } });
  const call = async (name, args = {}) => { const r = await ask('tools/call', { name, arguments: args }); if (r.isError) throw new Error(r.content[0].text); return r.content.map((c) => c.text); };
  return {
    call,
    /**
     * Every row between two times. A call returns at most 100, the earliest first. A server that pages says how to go
     * on; one that doesn't is asked again from the last row's time. Never a part passed off as the whole.
     */
    async rows(from, to) {
      const out = new Map(); let start = from, after;
      for (;;) {
        const [text, more] = await call('timeline', { from: start, to, limit: PAGE, ...(after && { after }) });
        const page = JSON.parse(text), before = out.size;
        for (const r of page) out.set(r.presence_capture_untrusted.provenance.capture_id, r);
        after = /after set to (cap_[\w-]+)/.exec(more ?? '')?.[1];
        if (after) continue;
        if (page.length < PAGE) return [...out.values()];
        if (out.size === before) throw new Error(`more than ${PAGE} captures share the time ${start}: they can't all be read`);
        start = page.at(-1).presence_capture_untrusted.provenance.captured_at;
      }
    },
    close: () => child.stdin.end(),
  };
}
