// Runs JavaScript in the page of an app that a TV shows, through the browser's own DevTools connection.
// base: where its list of pages is, such as http://localhost:19998. match: a part of the page's address.
export async function evaluate(base, match, expression, { timeout = 30000, tries = 40 } = {}) {
  let page;
  for (let i = 0; !page && i < tries; i++) {   // the connection, or the app, may still be starting
    try {
      const pages = await (await fetch(`${base}/json`, { signal: AbortSignal.timeout(2000) })).json();
      page = pages.find((p) => p.webSocketDebuggerUrl && p.url.includes(match));
    } catch { /* not there yet */ }
    if (!page) await new Promise((r) => setTimeout(r, 500));
  }
  if (!page) throw new Error('Live TV is not open on the TV, or does not answer');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  try {
    return await new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error('The TV did not answer in time')), timeout);
      const end = (f, v) => { clearTimeout(timer); f(v); };
      ws.onerror = ws.onclose = () => end(fail, new Error('The connection to the TV broke'));
      ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
      ws.onmessage = (m) => {
        const r = JSON.parse(m.data);
        if (r.id !== 1) return;
        const problem = r.error || (r.result && r.result.exceptionDetails);
        if (problem) end(fail, new Error('On the TV: ' + ((problem.exception && problem.exception.description) || problem.message || problem.text).split('\n')[0]));
        else end(done, r.result.result.value);
      };
    });
  } finally { ws.onclose = null; ws.close(); }
}
