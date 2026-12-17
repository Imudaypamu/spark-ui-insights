/* Spark UI Insights - service worker: runs the collector in the Spark UI tab and stores snapshots. */
'use strict';
importScripts('lib/analyze.js');

const KEEP = 12;

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg && msg.type === 'analyze') { analyzeTab(msg).then(reply, (e) => reply({ ok: false, error: String(e && e.message || e) })); return true; }
  if (msg && msg.type === 'deleteSnapshot') { deleteSnapshot(msg.id).then(() => reply({ ok: true })); return true; }
});

async function analyzeTab({ tabId, appId, attempt }) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['lib/collect.js'] });
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (a, b) => globalThis.SparkCollect.collect({ href: location.href, appId: a, attempt: b }),
    args: [appId || '', attempt || '']
  });
  const out = res && res.result;
  if (!out) return { ok: false, error: 'The page did not answer. Reload the Spark UI tab and try again.' };
  if (!out.ok) return out;
  const id = await saveSnapshot(out.snapshot);
  await chrome.tabs.create({ url: chrome.runtime.getURL('pages/dashboard.html?id=' + encodeURIComponent(id)) });
  return { ok: true, id };
}

async function saveSnapshot(snap) {
  const a = self.SparkAnalyze.analyze(snap);
  const id = `${a.app.id || 'app'}@${snap.collectedAt}`;
  const { index = [] } = await chrome.storage.local.get('index');
  const entry = { id, appId: a.app.id, name: a.app.name, collectedAt: snap.collectedAt, score: a.score, duration: a.app.duration, findings: a.findings.length, href: snap.source.href, sparkVersion: a.app.sparkVersion };
  const next = [entry, ...index.filter((x) => x.id !== id)];
  const drop = next.slice(KEEP);
  await chrome.storage.local.set({ index: next.slice(0, KEEP), ['snap:' + id]: snap });
  if (drop.length) await chrome.storage.local.remove(drop.map((d) => 'snap:' + d.id));
  return id;
}

async function deleteSnapshot(id) {
  const { index = [] } = await chrome.storage.local.get('index');
  await chrome.storage.local.set({ index: index.filter((x) => x.id !== id) });
  await chrome.storage.local.remove('snap:' + id);
}
