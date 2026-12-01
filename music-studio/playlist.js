import { targets, curve, MAX_POINTS } from './automation.js';
const NS='http://www.w3.org/2000/svg';
const el=(tag,txt)=>{const a=document.createElement(tag);if(txt!==undefined)a.textContent=txt;return a;};
const svg=(tag,attrs={})=>{const a=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,v);return a;};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const HEIGHT=86, HEADER=17, BOTTOM=6;
export function playlist(root,api){
  const viewport=root.querySelector('.playlist-scroll'), rows=root.querySelector('.playlist-rows'), cursor=el('div');
  const zoom=root.querySelector('select');
  let px=+zoom.value, selected=null, drag=null;
  cursor.className='playlist-cursor';
  function seek(e,grid){const r=grid.getBoundingClientRect();api.seek(clamp((e.clientX-r.left)/px,0,api.project().bars*4));}
  function gridBackground(grid){grid.classList.add('playlist-grid');grid.style.width=api.project().bars*4*px+'px';grid.style.setProperty('--beat',px+'px');grid.style.setProperty('--bar',4*px+'px');}
  function row(name,subtitle,kind){const row=el('div'), label=el('div'),grid=el('div');row.className='playlist-row '+kind;label.className='playlist-label';label.append(el('strong',name),el('small',subtitle));gridBackground(grid);row.append(label,grid);rows.append(row);return {row,label,grid};}
  function paintClip(c,area,desc){
    const w=c.length*px,h=HEIGHT-HEADER-BOTTOM;
    area.style.left=c.start*px+'px';area.style.width=w+'px';
    const picture=area.querySelector('svg');picture.setAttribute('viewBox',`0 0 ${Math.max(w,1)} ${HEIGHT}`);picture.replaceChildren();
    const X=q=>q.x*w,Y=q=>HEADER+(1-q.y)*h;
    const points=c.points;
    let line=`M ${X(points[0])} ${Y(points[0])}`, segments=[];
    for(let i=0;i<points.length-1;i++){
      const a=points[i],b=points[i+1], samples=clamp(Math.ceil((b.x-a.x)*w/6),4,40);
      let segment=`M ${X(a)} ${Y(a)}`;
      for(let j=1;j<=samples;j++){const t=j/samples, part=` L ${X(a)+(X(b)-X(a))*t} ${HEADER+(1-a.y-(b.y-a.y)*curve(t,a.bend))*h}`;line+=part;segment+=part;}
      segments.push(segment);
    }
    picture.append(svg('path',{d:line+` L ${w} ${HEIGHT} L 0 ${HEIGHT} Z`,class:'automation-fill'}),svg('path',{d:line,class:'automation-line'}));
    segments.forEach((d,i)=>picture.append(svg('path',{d,class:'automation-segment-hit','data-segment':i}))); 
    for(let i=0;i<points.length-1;i++){
      const a=points[i],b=points[i+1],v=a.y+(b.y-a.y)*curve(.5,a.bend);
      const mid=svg('circle',{cx:(X(a)+X(b))/2,cy:HEADER+(1-v)*h,r:4,class:'automation-curve-handle','data-curve':i});
      mid.append(svg('title'));mid.lastChild.textContent='Drag vertically to bend; double-click for linear';picture.append(mid);
    }
    points.forEach((q,i)=>{const node=svg('circle',{cx:X(q),cy:Y(q),r:5,class:'automation-point','data-point':i});const title=svg('title');title.textContent=`Beat ${(c.start+c.length*q.x+1).toFixed(2)} · ${desc.values?String(desc.decode(q.y)):Number(desc.decode(q.y).toFixed(3))}`;node.append(title);picture.append(node);});
    area.querySelector('.automation-caption').textContent=desc.name;
  }
  function clipRow(c,d){
    const {row,label,grid}=rowFactory(c,d);
    const area=el('div');area.className='automation-clip';area.dataset.clip=c.id;
    const cap=el('div'), edge=el('div'), picture=svg('svg',{width:'100%',height:HEIGHT,'aria-label':'Automation curve'});
    cap.className='automation-caption';edge.className='automation-resize';edge.title='Drag to resize automation clip';cap.title='Drag to move automation clip';
    area.append(picture,cap,edge);grid.append(area);paintClip(c,area,d);
    const choose=()=>{selected=c.id;rows.querySelectorAll('.automation-lane').forEach(r=>r.classList.toggle('chosen',r.dataset.clip===selected));};
    row.classList.toggle('chosen',selected===c.id);row.dataset.clip=c.id;
    label.querySelector('strong').onclick=choose;
    const remove=el('button','×');remove.title='Delete automation clip';remove.setAttribute('aria-label','Delete automation '+d.name);remove.onclick=()=>api.change(()=>{api.project().automation=api.project().automation.filter(x=>x.id!==c.id);});label.append(remove);
    const coords=e=>{const r=area.getBoundingClientRect();return {x:clamp((e.clientX-r.left)/r.width,0,1),y:clamp(1-(e.clientY-r.top-HEADER)/(HEIGHT-HEADER-BOTTOM),0,1)};};
    area.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();const point=e.target.closest('[data-point]');if(!point)return;const i=+point.dataset.point;if(i===0||i===c.points.length-1)return;api.change(()=>c.points.splice(i,1));};
    area.ondblclick=e=>{const a=e.target.closest('[data-curve]');if(a){e.preventDefault();api.change(()=>c.points[+a.dataset.curve].bend=0);}};
    area.onpointerdown=e=>{
      if(e.button!==0||drag)return;e.preventDefault();e.stopPropagation();choose();
      const p=e.target.closest('[data-point]'),cv=e.target.closest('[data-curve]'),seg=e.target.closest('[data-segment]');
      let type=p?'point':cv?'curve':seg?'curveLine':e.target===cap?'move':e.target===edge?'resize':'new',i=p?+p.dataset.point:cv?+cv.dataset.curve:seg?+seg.dataset.segment:-1;
      if(type==='new'&&c.points.length>=MAX_POINTS)return api.say('Automation point limit reached');
      const original=structuredClone(c);api.before();
      if(type==='new'){
        const q=coords(e), gap=Math.min(.01,Math.max(1e-6,1/(c.length*px)));
        i=c.points.findIndex(p=>p.x>q.x);if(i<1)i=c.points.length-1;
        if(q.x-c.points[i-1].x<gap){i--;c.points[i].y=q.y;}else if(c.points[i].x-q.x<gap)c.points[i].y=q.y;else c.points.splice(i,0,{...q,bend:0});
        type='point';
      }
      drag={id:e.pointerId,type,i,c,original,x:e.clientX,y:e.clientY};area.setPointerCapture(e.pointerId);paintClip(c,area,d);
    };
    area.onpointermove=e=>{
      if(drag?.id!==e.pointerId||drag.c!==c)return;
      const {type,i,original}=drag, q=coords(e), delta=(e.clientX-drag.x)/px, end=api.project().bars*4;
      const snap=e.shiftKey?delta:Math.round(delta*4)/4;
      if(type==='move')c.start=clamp(original.start+snap,0,end-c.length);
      if(type==='resize')c.length=clamp(original.length+snap,1/32,end-c.start);
      if(type==='point'){
        const p=c.points[i];p.y=q.y;
        if(i>0&&i<c.points.length-1){const lo=c.points[i-1].x,hi=c.points[i+1].x,gap=Math.min(1e-5,(hi-lo)/4);p.x=clamp(q.x,lo+gap,hi-gap);}
      }
      if(type==='curve'||type==='curveLine'){
        const a=c.points[i],b=c.points[i+1],sign=Math.sign(b.y-a.y)||1;
        a.bend=clamp(original.points[i].bend+(e.clientY-drag.y)/34*sign,-1,1);
      }
      paintClip(c,area,d);
    };
    function finish(e){if(drag?.id!==e.pointerId||drag.c!==c)return;const was=drag;drag=null;if(e.type==='pointercancel')Object.assign(c,was.original);else if(was.type==='curveLine'&&Math.abs(e.clientY-was.y)<3&&Math.abs(e.clientX-was.x)<3&&c.points.length<MAX_POINTS){const q=coords(e),a=c.points[was.i],b=c.points[was.i+1];if(q.x>a.x+1e-5&&q.x<b.x-1e-5){q.y=a.y+(b.y-a.y)*curve((q.x-a.x)/(b.x-a.x),a.bend);c.points.splice(was.i+1,0,{...q,bend:0});}}api.after();}
    area.onpointerup=area.onpointercancel=area.onlostpointercapture=finish;
    grid.onpointerdown=e=>{if(e.button===0&&e.target===grid)seek(e,grid);};
  }
  function rowFactory(c,d){return row(d.name,d.values?'STEP AUTOMATION':'AUTOMATION CLIP','automation-lane');}
  function draw(){
    if(drag)return;
    const oldX=viewport.scrollLeft,oldY=viewport.scrollTop,p=api.project(), map=targets(p).map;
    rows.replaceChildren();
    const ruler=row('Playlist','BAR / BEAT','playlist-ruler');
    for(let i=0;i<p.bars;i++){const tick=el('span',String(i+1));tick.className='playlist-bar';tick.style.left=i*4*px+'px';ruler.grid.append(tick);}
    ruler.grid.onpointerdown=e=>{if(e.button===0)seek(e,ruler.grid);};
    for(const [i,t] of p.tracks.entries()){
      const lane=row(t.name,`${String(i+1).padStart(2,'0')} · ${t.type} · ${t.notes.length} notes`,'playlist-track');
      lane.row.dataset.trackId=t.instrumentId;
      lane.row.style.setProperty('--track-color',api.colors[i%api.colors.length]);lane.row.classList.toggle('chosen',api.selected()===t.instrumentId);
      const grip=el('button','⠿');grip.className='playlist-grip';grip.title='Drag up/down or use arrow keys to reorder';grip.setAttribute('aria-label','Reorder '+t.name);
      lane.label.prepend(grip);grip.onkeydown=e=>{if(!['ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();e.stopPropagation();api.move(t.instrumentId,i+(e.key==='ArrowUp'?-1:1));};
      let moving=null;
      grip.onpointerdown=e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();moving={id:e.pointerId,start:e.clientY,to:i};grip.setPointerCapture(e.pointerId);};
      grip.onpointermove=e=>{if(moving?.id!==e.pointerId)return;const lanes=[...rows.querySelectorAll('.playlist-track')];let to=i,best=Infinity;for(let j=0;j<lanes.length;j++){const r=lanes[j].getBoundingClientRect(),dist=Math.abs(e.clientY-(r.top+r.height/2));if(dist<best){best=dist;to=j;}}moving.to=to;lanes.forEach((r,j)=>r.classList.toggle('drop-track',j===to));};
      const finish=e=>{if(moving?.id!==e.pointerId)return;const m=moving;moving=null;rows.querySelectorAll('.drop-track').forEach(r=>r.classList.remove('drop-track'));if(e.type==='pointerup'&&Math.abs(e.clientY-m.start)>4)api.move(t.instrumentId,m.to);};
      grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=finish;grip.onclick=e=>e.stopPropagation();
      lane.label.title='Select track · double-click to open Piano roll';lane.label.onclick=()=>api.select(t.instrumentId,false);lane.label.ondblclick=()=>api.select(t.instrumentId,true);
      const w=p.bars*4*px, picture=svg('svg',{viewBox:`0 0 ${w} 54`,width:w,height:54,'aria-label':t.name+' note overview'});
      if(t.notes.length){
        let low=127, high=0; for(const n of t.notes){low=Math.min(low,n.k);high=Math.max(high,n.k);}
        // Batched SVG paths, not thousands of independent DOM nodes.
        const occupied=new Set();let path='';
        for(const n of t.notes){const x=n.b*px, y=12+(high-n.k)*34/Math.max(12,high-low),width=Math.max(1,n.d*px);path+=`M${x.toFixed(2)} ${y.toFixed(2)}h${width.toFixed(2)}`;for(let b=Math.floor(n.b/4);b<=Math.floor((n.b+n.d-1e-8)/4);b++)occupied.add(b);}
        for(const b of occupied)picture.append(svg('rect',{x:b*4*px+.5,y:2,width:4*px-1,height:49,rx:3,class:'playlist-pattern'}));
        picture.append(svg('path',{d:path,class:'playlist-notes'}));
      }
      api.sampleDrop?.(lane.row,t.instrumentId);lane.grid.append(picture);lane.grid.onpointerdown=e=>{if(e.button===0){api.select(t.instrumentId,false);seek(e,lane.grid);}};lane.grid.ondblclick=()=>api.select(t.instrumentId,true);
      for(const c of p.automation||[])if(c.target.startsWith('track/'+t.instrumentId+'/')&&map.has(c.target))clipRow(c,map.get(c.target));
    }
    for(const c of p.automation||[])if(!c.target.startsWith('track/')&&map.has(c.target))clipRow(c,map.get(c.target));
    rows.append(cursor);viewport.scrollLeft=oldX;viewport.scrollTop=oldY;position(api.beat());
  }
  function position(b){cursor.style.left=`calc(var(--playlist-label) + ${b*px}px)`;}
  zoom.onchange=()=>{px=+zoom.value;draw();};
  function reveal(id){selected=id;draw();const r=Array.from(rows.querySelectorAll('.automation-lane')).find(r=>r.dataset.clip===id);r?.scrollIntoView({block:'nearest',inline:'nearest'});}
  root.querySelector('.playlist-delete').onclick=()=>{if(selected)api.change(()=>{api.project().automation=api.project().automation.filter(c=>c.id!==selected);selected=null;});};
  return {draw,position,reveal};
}
