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
  const tool = screen.matches('.hgsd-sidebar-music,.hgsd-sidebar-restore,.hgsd-sidebar-fx,.hgsd-sidebar-focus');
  const glass = document.createElement('div');
  glass.id='crt-glass';
  glass.hidden=true;
  glass.setAttribute('aria-hidden','true');
  root.append(tool ? glass : svg);

  const controls = [
    {id:'crt-dial', name:'Curvature', key:'curvature'},
    {id:'crt-vertical', name:'Vertical', key:'vertical'},
    {id:'crt-horizontal', name:'Horizontal', key:'horizontal'}
  ];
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
    for (const {dial,n,name} of controls) {
      dial.style.setProperty('--turn',n*1.35+'deg');
      dial.setAttribute('aria-valuenow',n);
      const text=name+' '+(n>0?'+':'')+n;
      dial.setAttribute('aria-valuetext',text);
      dial.firstChild.textContent=text;
    }
    // Move the entire scrollport. Equal and opposite inset changes keep
    // its width and height constant, so a drag never rewraps the text.
    const dy = controls[1].n * .025, dx = controls[2].n * .02;
    screen.style.setProperty('--crt-up',(2.5-dy)+'%');
    screen.style.setProperty('--crt-down',(2.5+dy)+'%');
    screen.style.setProperty('--crt-left',(2-dx)+'%');
    screen.style.setProperty('--crt-right',(2+dx)+'%');
    const curvature=controls[0].n;
    value=tool ? 0 : curvature;
    if (tool) {
      glass.hidden=!curvature;
      if (!curvature) return;
      const r=screen.getBoundingClientRect();
      const depth=Math.abs(curvature)/100;
      Object.assign(glass.style,{
        left:r.left+'px', top:r.top+'px',width:r.width+'px',height:r.height+'px',
        borderRadius:curvature>0 ? (depth*7)+'%' : '0',
        boxShadow:curvature>0 ? 'inset 0 0 '+(28*depth)+'px rgba(0,0,0,.68)' : 'none',
        background:curvature<0 ? ['top','bottom','left','right'].map(side=>
          'radial-gradient(ellipse '+(['top','bottom'].includes(side)?'54% 5%':'4% 54%')+
          ' at '+side+', rgba(0,0,0,'+(.6*depth)+'), transparent)').join(',') : 'none'
      });
      return;
    }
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
  if (!tool) document.addEventListener('click',e=>{
    // Keyboard activation in Firefox can have detail=1 and no pointer.
    // Keep the focused link as the target instead of looking at pixel (0,0).
    if (e.pointerId === -1 || e.mozInputSource === 6) return;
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
  // Keep the same setting across pages, including pages restored from history.
  const storageKey = c => 'hgsd.crt.'+c.key+'.v1';
  function loadValue(c) {
    for (const name of ['localStorage','sessionStorage']) {
      try {
        const raw = window[name].getItem(storageKey(c));
        if (raw === null) continue;
        const n = Number(raw);
        return Number.isInteger(n) && Math.abs(n) <= 100 ? n : 0;
      } catch { /* Storage may be disabled. */ }
    }
    return 0;
  }
  function saveValue(c) {
    for (const name of ['localStorage','sessionStorage']) {
      try {
        window[name].setItem(storageKey(c), String(c.n));
        return;
      } catch { /* The dial still works without storage. */ }
    }
  }
  function restore() {
    for (const c of controls) c.n = loadValue(c);
    if (frame) cancelAnimationFrame(frame);
    render();
  }
  function set(c,v) {
    const next = Math.max(-100, Math.min(100, Math.round(v)));
    if (c.n===next) return;
    c.n=next;
    if (drag?.control===c) drag.changed=true;
    else saveValue(c);
    schedule();
  }
  function finishDrag() {
    if (drag?.changed) saveValue(drag.control);
    drag=null;
  }

  function install(c,slot) {
    const dial=c.dial=document.createElement('div');
    dial.className='crt-knob';
    dial.id=c.id;
    dial.style.setProperty('--slot',slot);
    dial.tabIndex=0;
    dial.setAttribute('role','slider');
    dial.setAttribute('aria-label',c.name);
    dial.setAttribute('aria-valuemin','-100');
    dial.setAttribute('aria-valuemax','100');
    if (slot===1) dial.setAttribute('aria-orientation','vertical');
    dial.setAttribute('aria-description','Drag or scroll. Double-click to reset.');
    dial.append(document.createElement('span'));
    root.append(dial);
    dial.addEventListener('pointerdown', e=>{
      if (drag || !e.isPrimary || e.button!==0) return;
      const r=dial.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
      const x=e.clientX-cx,y=e.clientY-cy, distance=Math.hypot(x,y);
      drag={control:c,id:e.pointerId,x:e.clientX,y:e.clientY,cx,cy,start:c.n,
        angle:Math.atan2(y,x),circular:distance>r.width*.23 && distance<=r.width*.55,
        radius:r.width/2};
      dial.setPointerCapture(e.pointerId);
      dial.focus({preventScroll:true});
    });
    dial.addEventListener('pointermove', e=>{
      e.stopPropagation();
      if (drag?.control!==c || drag.id!==e.pointerId) return;
      if (!drag.circular) {
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
        // Horizontal dragging also allows downward adjustment near the window edge.
        const vertical = Math.abs(dx)>Math.abs(dy) ? dx : dy;
        set(c,drag.start+(slot===1 ? vertical : slot===2 ? dx : dx-dy));
        return;
      }
      const x=e.clientX-drag.cx,y=e.clientY-drag.cy;
      if (Math.hypot(x,y)<drag.radius*.18) return;
      const angle=Math.atan2(y,x),delta=angle-drag.angle;
      drag.angle=angle;
      drag.start=Math.max(-100,Math.min(100,drag.start+Math.atan2(Math.sin(delta),Math.cos(delta))*180/Math.PI/1.35));
      set(c,drag.start);
    });
    for (const event of ['pointerup','pointercancel','lostpointercapture']) {
      dial.addEventListener(event,e=>{if (drag?.id===e.pointerId) finishDrag();});
    }
    dial.addEventListener('dblclick',()=>set(c,0));
    dial.addEventListener('wheel',e=>{
      if (e.ctrlKey || !e.deltaY) return;
      e.preventDefault();
      set(c,c.n+Math.sign(e.deltaY)*(slot===1 ? 5 : -5));
    },{passive:false});
    dial.addEventListener('keydown',e=>{
      const step=e.shiftKey?10:1, up=slot===1 ? -step : step;
      const keys={ArrowUp:c.n+up,ArrowDown:c.n-up,ArrowRight:c.n+step,ArrowLeft:c.n-step,
        Home:-100,End:100,Enter:0,'0':0,' ':0};
      if (!Object.hasOwn(keys,e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      set(c,keys[e.key]);
    });
  }
  controls.forEach(install);
  restore();
  window.addEventListener('pagehide',finishDrag);
  window.addEventListener('pageshow',e=>{if (e.persisted) restore();});
  window.addEventListener('storage',e=>{
    if (e.key!==null && !controls.some(c=>storageKey(c)===e.key)) return;
    for (const c of controls) if (drag?.control!==c) c.n=loadValue(c);
    schedule();
  });
  window.addEventListener('resize',schedule);
})();
