/* Same-origin, temporary image handoff. No image data is sent to a server. */
(() => {
  'use strict';
  const DB = 'hgsd-online-image-transfer-v1', STORE = 'images';
  const TTL = 15 * 60 * 1000;
  const validId = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id);
  function database() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, {keyPath: 'id'});
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || Error('Browser storage is unavailable.'));
      req.onblocked = () => reject(Error('Browser storage is blocked.'));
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
  function filename(name) {
    return (String(name || 'Image').replace(/\.[^.]+$/, '').slice(0, 180) || 'Image') + '.png';
  }
  async function send({destination, target, link, render, name, status}) {
    link.hidden = true;
    link.removeAttribute('href');
    // Reserve the new tab while the user's click still grants popup permission.
    let tab = null;
    try {
      tab = window.open('about:blank', '_blank');
      if (tab) {
        tab.opener = null;
        tab.document.title = 'Preparing image transfer';
        tab.document.body.textContent = 'Preparing your edited image…';
      }
    } catch { /* The manual link below also works when popups are blocked. */ }
    try {
      const blob = await render();
      if (!(blob instanceof Blob) || blob.type !== 'image/png' || !blob.size) throw Error('Could not render the image as PNG.');
      const id = crypto.randomUUID();
      await transaction('readwrite', store => {
        clean(store);
        store.put({id, target, blob, name: filename(name), expires: Date.now() + TTL});
      });
      const url = new URL(destination, location.href);
      if (url.origin !== location.origin) throw Error('Image transfer requires both tools on the same website.');
      url.hash = 'image-transfer=' + id;
      let opened = false;
      try { if (tab && !tab.closed) { tab.location.replace(url.href); opened = true; } } catch {}
      if (!opened) { link.href = url.href; link.hidden = false; }
      status(opened ? 'Edited image sent. Your current project is still open.' : 'Image ready. Click the transfer link to open the other editor.');
    } catch (error) {
      try { if (tab && !tab.closed) tab.close(); } catch {}
      throw error;
    }
  }
  async function receive(target, importImage, status) {
    const match = /^#image-transfer=([a-f0-9-]+)$/.exec(location.hash);
    if (!match) return;
    const id = match[1];
    if (!validId(id)) { status('Invalid image transfer link.', true); return; }
    try {
      const record = await transaction('readonly', (store, result) => {
        const req = store.get(id);
        req.onsuccess = () => result(req.result);
      });
      if (!record || record.expires <= Date.now() || record.target !== target || !(record.blob instanceof Blob) || record.blob.type !== 'image/png') {
        throw Error('Transfer expired or unavailable. Send the image again from the other editor.');
      }
      status('Importing edited image…');
      await importImage(new File([record.blob], record.name, {type: 'image/png'}));
      // Do not remove the transfer before the receiving editor has opened it.
      history.replaceState(history.state, '', location.pathname + location.search);
      try { await transaction('readwrite', store => { store.delete(id); clean(store); }); } catch { /* Expired data is cleaned on the next transfer. */ }
    } catch (error) { status('Image transfer failed: ' + (error.message || error), true); }
  }
  window.HGSDImageTransfer = Object.freeze({send, receive});
})();
