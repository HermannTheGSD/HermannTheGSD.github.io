// Initialize the single manually placed display unit after the document is parsed.
(() => {
  const unit = document.querySelector('#hgsd-banner ins.adsbygoogle');
  if (!unit) return;
  try { (window.adsbygoogle = window.adsbygoogle || []).push({}); }
  catch (error) { console.warn('Advertisement unavailable:', error); }
})();
