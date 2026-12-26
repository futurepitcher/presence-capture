/** Reads Capture the way any agent does: through its own local, read-only server, under a grant the person gave. */
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const PAGE = 100;

/** `quiet`: what the server says about itself is dropped, where the caller must be sure no word from the screen gets out. */
export async function openCapture({ command, args, env, quiet = false }) {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', quiet ? 'ignore' : 'inherit'], env: { ...process.env, ...env } });
  const waiting = new Map(); let n = 0, over = null;
  const end = (why) => { over ??= why; for (const f of waiting.values()) f({ error: { message: over } }); waiting.clear(); };
  createInterface({ input: child.stdout }).on('line', (l) => {
    let m; try { m = JSON.parse(l); } catch { end("Capture's server said something that isn't JSON"); child.kill(); return; } // and it's never quoted
    waiting.get(m?.id)?.(m); waiting.delete(m?.id);
  });
  child.on('error', () => end("Capture's server didn't start"));
  child.stdin.on('error', () => {}); // it stopped: `exit` says so
  child.on('exit', () => end('Capture stopped answering'));
  const ask = (method, params) => new Promise((ok, no) => {
    if (over) return no(new Error(over));
    const id = ++n; waiting.set(id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result)));
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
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
