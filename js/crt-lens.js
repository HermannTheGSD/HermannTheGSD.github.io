(() => {
  'use strict';
  const root = document.documentElement, screen = document.body;
  if (!screen || document.getElementById('crt-dial')) return;

  // Keep the filter definition outside the element it filters.
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:fixed;pointer-events:none;overflow:hidden';
  svg.innerHTML = '<defs><filter id="crt-optics" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">' +
    '<feImage x="0%" y="0%" width="100%" height="100%" preserveAspectRatio="none" result="field"/>' +
    '<feDisplacementMap in="SourceGraphic" in2="field" scale="0" xChannelSelector="R" yChannelSelector="G"/></filter></defs>';
  const image = svg.querySelector('feImage'), warp = svg.querySelector('feDisplacementMap');
  const dial = document.createElement('div');
  dial.id = 'crt-dial';
  dial.tabIndex = 0;
  dial.setAttribute('role','slider');
  dial.setAttribute('aria-label','Screen curvature');
  dial.setAttribute('aria-valuemin','-100');
  dial.setAttribute('aria-valuemax','100');
  dial.title = 'Screen curvature · Drag or scroll · Double-click to reset';
  root.append(svg, dial);

  let value = 0, drag = null, frame = 0, lastKey = '';
  const maps = new Map();
  // Inverse radial sampling. The convex field anchors the four side
  // midpoints. The concave field anchors the corners, keeping edges visible.
  function radial(r2,sign) { return sign > 0 ? r2-1 : (2-r2)*0.7; }
  function field(w,h,sign) {
    const canvas = document.createElement('canvas');
    const n = canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const pixels = ctx.createImageData(n,n), data = pixels.data;
    const size = Math.max(w,h);
    for (let j=0,i=0; j<n; ++j) {
      const y = (2*j+1)/n-1;
      for (let k=0; k<n; ++k) {
        const x = (2*k+1)/n-1;
        const r2 = x*x + y*y;
        const d = radial(r2,sign);
        data[i++] = 127.5*(1+x*d*w/size);
        data[i++] = 127.5*(1+y*d*h/size);
        data[i++] = 0;
        data[i++] = 255;
      }
    }
    ctx.putImageData(pixels,0,0);
    return canvas.toDataURL();
  }
  function render() {
    frame = 0;
    dial.style.setProperty('--turn', value*1.35+'deg');
    dial.setAttribute('aria-valuenow',value);
    dial.setAttribute('aria-valuetext',value ? (value>0?'Convex +':'Concave ')+value : 'Flat 0');
    if (!value) {
      screen.classList.remove('crt-curved');
      return;
    }
    const {width:w,height:h} = screen.getBoundingClientRect();
    const sign = Math.sign(value);
    const key = sign + '/' + (w/h).toFixed(3);
    if (key !== lastKey) {
      if (!maps.has(key)) {
        if (maps.size >= 4) maps.clear();
        maps.set(key,field(w,h,sign));
      }
      image.setAttribute('href',maps.get(key));
      lastKey = key;
    }
    warp.setAttribute('scale', Math.max(w,h)*0.0014*Math.abs(value));
    screen.classList.add('crt-curved');
  }
  // SVG filters only move pixels. Map a screen point back to the original
  // layout for the site links, gallery and the home page game.
  function sourcePoint(e) {
    const clientX=e.clientX, clientY=e.clientY;
    if (!value) return {clientX,clientY};
    const r=screen.getBoundingClientRect();
    const x=2*(clientX-r.left)/r.width-1, y=2*(clientY-r.top)/r.height-1;
    if (Math.abs(x)>1 || Math.abs(y)>1) return {clientX,clientY};
    const factor=radial(x*x+y*y,value)*0.0007*Math.abs(value);
    return {clientX:clientX+x*factor*r.width,clientY:clientY+y*factor*r.height};
  }
  window.hgsdScreenPoint=sourcePoint;
  const targets='a[href], .hgsd-site-sidebar button, #hgsd-breakout-layer button, .hgsd-gallery button';
  document.addEventListener('click',e=>{
    if (!value || !e.isTrusted || !e.detail || e.button || e.defaultPrevented ||
        !screen.contains(e.target) || e.target.closest('dialog, [popover], iframe, ins.adsbygoogle')) return;
    const point=sourcePoint(e);
    const under=document.elementFromPoint(point.clientX,point.clientY);
    const actual=e.target.closest(targets);
    const visible=under?.closest(targets) || null;
    if (visible===actual || (visible && !screen.contains(visible))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!visible || visible.matches(':disabled')) return;
    visible.focus({preventScroll:true});
    visible.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,view:window,
      ...point,ctrlKey:e.ctrlKey,metaKey:e.metaKey,shiftKey:e.shiftKey,altKey:e.altKey}));
  },true);
  function schedule() { if (!frame) frame = requestAnimationFrame(render); }
  function set(v) {
    value = Math.max(-100, Math.min(100, Math.round(v)));
    schedule();
  }
  render();
  window.addEventListener('resize',schedule);
  dial.addEventListener('pointerdown', e => {
    if (drag || !e.isPrimary || e.button !== 0) return;
    const r = dial.getBoundingClientRect();
    const x = e.clientX-r.left-r.width/2, y = e.clientY-r.top-r.height/2;
    drag = {id:e.pointerId,x:e.clientX,y:e.clientY,cx:r.left+r.width/2,cy:r.top+r.height/2,
      start:value, angle:Math.atan2(y,x), circular:Math.hypot(x,y)>r.width*.23, radius:r.width/2};
    dial.setPointerCapture(e.pointerId);
    dial.focus({preventScroll:true});
  });
  dial.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId) return;
    e.stopPropagation();
    if (!drag.circular) {
      // A grab near the spindle uses a linear drag to avoid an angular jump.
      set(drag.start + (e.clientX-drag.x+drag.y-e.clientY)*100/Math.max(80,drag.radius*3));
      return;
    }
    const x=e.clientX-drag.cx, y=e.clientY-drag.cy;
    if (Math.hypot(x,y)<drag.radius*.18) return;
    const angle=Math.atan2(y,x), delta=angle-drag.angle;
    drag.angle=angle;
    drag.start=Math.max(-100, Math.min(100, drag.start+Math.atan2(Math.sin(delta),Math.cos(delta))*180/Math.PI/1.35));
    set(drag.start);
  });
  function release(e) { if (drag && drag.id===e.pointerId) drag=null; }
  for (const event of ['pointerup','pointercancel','lostpointercapture']) dial.addEventListener(event,release);
  dial.addEventListener('dblclick',()=>set(0));
  dial.addEventListener('wheel',e=>{
    if (e.ctrlKey || !e.deltaY) return;
    e.preventDefault();
    set(value-Math.sign(e.deltaY)*5);
  },{passive:false});
  dial.addEventListener('keydown',e=>{
    const step=e.shiftKey?10:1;
    const keys={ArrowUp:value+step,ArrowRight:value+step,ArrowDown:value-step,ArrowLeft:value-step,
      Home:-100,End:100,Enter:0,'0':0,' ':0};
    if (!Object.hasOwn(keys,e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    set(keys[e.key]);
  });
})();
