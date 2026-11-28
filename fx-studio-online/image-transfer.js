/* Local, same-origin image transfer. Images never leave the browser. */
(() => {
  'use strict';
  const DB = 'hgsd-online-image-transfer-v1', STORE = 'images';
  const TTL = 15 * 60 * 1000, CHANNEL = 'hgsd-online-image-transfer-v2';
  const validId = id => typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id);
  const validBlob = blob => blob instanceof Blob && blob.type === 'image/png' && blob.size > 0;
  const deadline = (p, ms, message) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(message)), ms);
    p.then(v => { clearTimeout(timer); resolve(v); }, e => { clearTimeout(timer); reject(e); });
  });
  function database() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      let abandoned = false;
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, {keyPath: 'id'}); };
      req.onsuccess = () => { if (abandoned) req.result.close(); else resolve(req.result); };
      req.onerror = () => reject(req.error || Error('Browser storage is unavailable.'));
      req.onblocked = () => { abandoned = true; reject(Error('Browser storage is blocked.')); };
    });
  }
  async function transaction(mode, action) {
    const db = await database();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode), store = tx.objectStore(STORE);
        let result;
        tx.oncomplete = () => resolve(result);
        tx.onabort = tx.onerror = () => reject(tx.error || Error('Image transfer storage failed.'));
        try { action(store, value => { result = value; }); }
        catch (error) { tx.abort(); reject(error); }
      });
    } finally { db.close(); }
  }
  function clean(store) {
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      if (cursor.value.expires <= Date.now()) cursor.delete();
      cursor.continue();
    };
  }
  function filename(name) { return (String(name || 'Image').replace(/\.[^.]+$/, '').slice(0, 180) || 'Image') + '.png'; }
  function channel() { try { return new BroadcastChannel(CHANNEL); } catch { return null; } }
  function post(ch, message) { try { ch?.postMessage(message); } catch {} }
  function matches(record, id, target) {
    return record && record.id === id && record.target === target && record.expires > Date.now() && validBlob(record.blob);
  }
  async function send({destination, target, link, render, name, status}) {
    const url = new URL(destination, location.href);
    if (url.origin !== location.origin) throw Error('Image transfer requires both tools on the same website.');
    link.hidden = true; link.removeAttribute('href');
    const id = crypto.randomUUID();
    // Query token also forces a fresh HTML request; hash supports older receivers.
    url.searchParams.set('image-transfer', id);
    url.hash = 'image-transfer=' + id;
    let tab = null, ch = null, timer = null, expiry = null, acknowledged = false, navigated = false;
    try {
      tab = window.open('about:blank', '_blank');
      if (tab) { tab.opener = null; tab.document.title = 'Preparing image transfer'; tab.document.body.textContent = 'Preparing your edited image…'; }
    } catch { /* The manual link also works when popups are blocked. */ }
    const closeChannel = () => { clearTimeout(timer); clearTimeout(expiry); try { ch?.close(); } catch {} ch = null; };
    try {
      const blob = await render();
      if (!validBlob(blob)) throw Error('Could not render the image as PNG.');
      const record = {id, target, blob, name: filename(name), expires: Date.now() + TTL};
      ch = channel();
      if (ch) {
        ch.onmessage = ({data}) => {
          if (!data || data.id !== id || data.target !== target) return;
          if (data.kind === 'request' && Date.now() < record.expires) post(ch, {kind:'image', id, target, record});
          if (data.kind === 'received') {
            acknowledged = true;
            if (link.href === url.href) { link.hidden = true; link.removeAttribute('href'); status('Edited image opened in the other editor. Your current project is still open.'); }
            closeChannel();
          }
        };
        expiry = setTimeout(closeChannel, TTL);
      }
      let stored = false;
      try {
        await deadline(transaction('readwrite', store => { clean(store); store.put(record); }), 5000, 'Browser storage timed out.');
        stored = true;
      } catch (error) { if (!ch) throw error; }
      // Always leave a manual retry link until the receiver confirms import.
      link.href = url.href; link.hidden = false;
      try { if (tab && !tab.closed) { tab.location.replace(url.href); navigated = true; } } catch {}
      if (!acknowledged) status(navigated ? 'Waiting for the other editor to import the image…' : 'Image ready. Click the transfer link to open the other editor.');
      if (navigated && !acknowledged) timer = setTimeout(() => {
        if (link.href === url.href && !acknowledged) status('Import not confirmed. Use the transfer link to retry. Keep this tab open.');
      }, 12000);
      if (!stored && !navigated) status('Image ready. Click the transfer link and keep this tab open.');
    } catch (error) {
      closeChannel();
      try { if (tab && !tab.closed && !navigated) tab.close(); } catch {}
      throw error;
    }
  }
  async function receive(target, importImage, status) {
    const url = new URL(location.href);
    const match = /^#image-transfer=(.*)$/.exec(url.hash);
    const id = url.searchParams.get('image-transfer') || match?.[1];
    if (!id) return;
    if (!validId(id)) { status('Invalid image transfer link.', true); return; }
    status('Importing edited image…');
    const ch = channel();
    let interval, resolveMessage;
    const incoming = new Promise(resolve => { resolveMessage = resolve; });
    if (ch) {
      ch.onmessage = ({data}) => {
        if (data?.kind === 'image' && data.id === id && data.target === target && matches(data.record,id,target)) resolveMessage(data.record);
      };
      const ask = () => post(ch, {kind:'request', id, target});
      ask(); interval = setInterval(ask, 500);
    }
    try {
      const stored = deadline(transaction('readonly', (store, result) => {
        const req = store.get(id); req.onsuccess = () => result(req.result);
      }), 5000, 'Browser storage timed out.').then(record => {
        if (!matches(record,id,target)) throw Error('Transfer expired or unavailable.');
        return record;
      });
      const record = ch ? await deadline(Promise.any([stored, incoming]), 8000, 'Image unavailable. Keep the sending editor open and retry the transfer.') : await stored;
      clearInterval(interval);
      await importImage(new File([record.blob], record.name, {type:'image/png'}));
      post(ch, {kind:'received', id, target});
      url.searchParams.delete('image-transfer');
      if (match) url.hash = '';
      try { history.replaceState(history.state, '', url.pathname + url.search + url.hash); } catch {}
      // Keep the record until TTL/next cleanup, so a reload or retry does not race a deletion.
      // If the DB was unavailable, the live sender has already supplied the image directly.
    } catch (error) {
      status('Image transfer failed: ' + (error.message || error) + ' Retry from the sending editor or reload this page.', true);
    } finally { clearInterval(interval); try { ch?.close(); } catch {} }
  }
  window.HGSDImageTransfer = Object.freeze({send, receive});
})();
