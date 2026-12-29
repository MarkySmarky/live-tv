// Runs JavaScript in the page of an app that a TV shows, through the browser's own DevTools connection.
// base: where its list of pages is, such as http://localhost:19998. match: a part of the page's address.
async function connect(base, match, tries) {
  let page;
  for (let i = 0; !page && i < tries; i++) {   // the connection, or the app, may still be starting
    try {
      const pages = await (await fetch(`${base}/json`, { signal: AbortSignal.timeout(2000) })).json();
      page = pages.find((p) => p.webSocketDebuggerUrl && p.url.includes(match));
    } catch { /* not there yet */ }
    if (!page) await new Promise((r) => setTimeout(r, 500));
  }
  if (!page) throw new Error('Live TV is not open on the TV, or does not answer');
  const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(), listeners = [];
  let last = 0, broken = null;
  const fail = () => { broken = new Error('The connection to the TV broke'); for (const w of waiting.values()) w.no(broken); };
  await new Promise((yes, no) => { ws.onopen = yes; ws.onerror = ws.onclose = () => { fail(); no(broken); }; });
  ws.onerror = ws.onclose = fail;
  ws.onmessage = (m) => {
    const r = JSON.parse(m.data), w = waiting.get(r.id);
    if (!w) { for (const l of listeners) l(r); return; }
    waiting.delete(r.id);
    if (r.error) w.no(new Error('On the TV: ' + r.error.message)); else w.yes(r.result);
  };
  return {
    send: (method, params = {}) => new Promise((yes, no) => {
      if (broken) { no(broken); return; }
      waiting.set(++last, { yes, no });
      ws.send(JSON.stringify({ id: last, method, params }));
    }),
    on: (l) => listeners.push(l),
    close: () => { ws.onclose = ws.onerror = null; ws.close(); },
  };
}

function inTime(work, ms) {
  let timer;
  return Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(new Error('The TV did not answer in time')), ms); })]).finally(() => clearTimeout(timer));
}

async function run(tv, expression) {
  const { result, exceptionDetails: e } = await tv.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (e) throw new Error('On the TV: ' + ((e.exception && e.exception.description) || e.text).split('\n')[0]);
  return result.value;
}

export async function evaluate(base, match, expression, { timeout = 30000, tries = 40 } = {}) {
  const tv = await connect(base, match, tries);
  try { return await inTime(run(tv, expression), timeout); } finally { tv.close(); }
}

// The same, and what the TV's browser did meanwhile: { value, work: { Paint: { times, ms, longest }, … } }, the most time first.
export async function traced(base, match, expression, { timeout = 120000, tries = 40 } = {}) {
  const tv = await connect(base, match, tries), work = {};
  const done = new Promise((yes) => tv.on((e) => {
    if (e.method === 'Tracing.tracingComplete') yes();
    if (e.method === 'Tracing.dataCollected') for (const { ph, name, dur = 0 } of e.params.value) if (ph === 'X') {
      const w = work[name] = work[name] || { times: 0, ms: 0, longest: 0 };
      w.times++; w.ms += dur / 1000; w.longest = Math.max(w.longest, dur / 1000);
    }
  }));
  try {
    return await inTime((async () => {
      await tv.send('Tracing.start', { transferMode: 'ReportEvents', categories: 'devtools.timeline,disabled-by-default-devtools.timeline,cc' });
      const value = await run(tv, expression);
      await tv.send('Tracing.end');
      await done;
      const sorted = Object.entries(work).sort((a, b) => b[1].ms - a[1].ms)
        .map(([name, w]) => [name, { times: w.times, ms: Math.round(w.ms), longest: Math.round(w.longest) }]);
      return { value, work: Object.fromEntries(sorted) };
    })(), timeout);
  } finally { tv.close(); }
}
