/* Automatic blog image viewer, including images added in future posts. */
(() => {
  'use strict';
  const blog = document.getElementById('iyu57b');
  if (!blog || typeof HTMLDialogElement === 'undefined' ||
      typeof HTMLDialogElement.prototype.showModal !== 'function') return;

  const dialog = document.createElement('dialog');
  dialog.id = 'hgsd-lightbox';
  dialog.setAttribute('aria-label', 'Enlarged blog image');
  const frame = document.createElement('div');
  frame.className = 'lightbox-frame';
  const image = document.createElement('img');
  image.alt = '';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'lightbox-close';
  close.setAttribute('aria-label', 'Close image');
  close.textContent = '×';
  frame.append(image, close);
  dialog.append(frame);
  document.body.append(dialog);

  let active = null;
  const enhance = (thumbnail) => {
    // Do not override an intentional link or button supplied by the author.
    if (thumbnail.closest('a, button')) return;
    thumbnail.dataset.blogZoom = '';
    thumbnail.tabIndex = 0;
    thumbnail.setAttribute('role', 'button');
    thumbnail.setAttribute('aria-haspopup', 'dialog');
    thumbnail.setAttribute('aria-label', thumbnail.alt.trim()
      ? `Enlarge image: ${thumbnail.alt.trim()}` : 'Enlarge blog image');
  };
  blog.querySelectorAll('img').forEach(enhance);
  // Event delegation handles new images; the observer gives them keyboard
  // access as soon as they are inserted, without any per-image setup.
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node.matches('img')) enhance(node);
        node.querySelectorAll('img').forEach(enhance);
      }
    }
  });
  observer.observe(blog, { childList: true, subtree: true });

  function open(thumbnail) {
    if (dialog.open) return;
    const source = thumbnail.dataset.full || thumbnail.currentSrc ||
      thumbnail.getAttribute('src');
    if (!source) return;
    active = thumbnail;
    image.alt = thumbnail.alt;
    image.src = source;
    dialog.showModal();
    document.documentElement.classList.add('lightbox-open');
    close.focus({ preventScroll: true });
  }
  blog.addEventListener('click', (event) => {
    const target = event.target;
    if (target instanceof HTMLImageElement && target.hasAttribute('data-blog-zoom') &&
        !target.closest('a, button')) open(target);
  });
  blog.addEventListener('keydown', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLImageElement) || !target.hasAttribute('data-blog-zoom') ||
        target.closest('a, button') || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    if (!event.repeat) open(target);
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('lightbox-open');
    image.removeAttribute('src');
    if (active && active.isConnected) active.focus({ preventScroll: true });
    active = null;
  });
})();
