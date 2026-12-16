/* Alternate the featured project at midnight and noon in Finland. */
(() => {
  'use strict';
  const link = document.querySelector('#daily-project-image');
  const image = link?.querySelector('img');
  if (!image) return;
  const projects = [
    { image: '/assets/FXStudioAnimation.gif', url: '/fx-studio-for-images/', name: 'FX Studio for Images' },
    { image: '/assets/AppIco.png', url: '/littleshepcleaner/', name: 'LittleShepCleaner' },
    { image: '/assets/thumbs/GSDplayer_logo.webp', url: '/gsdplayer/', name: 'GSDplayer' }
  ];
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Helsinki', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23'
  });
  let previousSlot;
  function update() {
    const parts = Object.fromEntries(formatter.formatToParts(new Date()).map(({type,value}) => [type,value]));
    const day = Date.UTC(+parts.year, +parts.month - 1, +parts.day) / 86400000;
    const slot = day * 2 + (+parts.hour >= 12 ? 1 : 0);
    if (slot === previousSlot) return;
    const project = projects[((slot % projects.length) + projects.length) % projects.length];
    image.src = project.image;
    image.alt = project.name;
    link.href = project.url;
    link.setAttribute('aria-label', 'Open project: ' + project.name);
    previousSlot = slot;
  }
  update();
  setInterval(update, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
})();
