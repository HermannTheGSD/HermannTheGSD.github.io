/* Optional Ko-fi widget. A normal support link remains available if blocked. */
(() => {
  'use strict';
  const script = document.createElement('script');
  script.src = 'https://storage.ko-fi.com/cdn/scripts/overlay-widget.js';
  script.async = true;
  script.addEventListener('load', () => {
    try {
      if (window.kofiWidgetOverlay?.draw) window.kofiWidgetOverlay.draw('hermannthegermanshepherd', {
        type: 'floating-chat', 'floating-chat.donateButton.text': 'Support me',
        'floating-chat.donateButton.background-color': '#5cb85c', 'floating-chat.donateButton.text-color': '#fff'
      });
    } catch (error) { console.warn('Ko-fi widget unavailable; use the support link.', error); }
  });
  document.head.append(script);
})();
