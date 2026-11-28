/* Shared, keyboard-accessible image viewer. */
(() => {
  'use strict';
  const buttons = document.querySelectorAll('.hgsd-gallery > button');
  if (!buttons.length) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'hgsd-lightbox';
  dialog.setAttribute('aria-label', 'Enlarged image');
  dialog.innerHTML = '<div class="lightbox-frame"><img alt=""><button type="button" class="lightbox-close" aria-label="Close image">×</button></div>';
  document.body.append(dialog);
  const image = dialog.querySelector('img');
  const close = dialog.querySelector('button');
  let active;
  for (const button of buttons) {
    button.addEventListener('click', () => {
      if (dialog.open) return;
      const thumbnail = button.querySelector('img');
      active = button;
      image.src = thumbnail.dataset.full || thumbnail.currentSrc || thumbnail.src;
      image.alt = thumbnail.alt;
      dialog.showModal();
      document.documentElement.classList.add('lightbox-open');
      close.focus({preventScroll:true});
    });
  }
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('lightbox-open');
    image.removeAttribute('src');
    active?.focus({preventScroll:true});
    active = null;
  });
})();
