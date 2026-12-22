'use strict';
const root=new URL('runtime/',self.location.href).href;
let engine;
async function initialize(){
 importScripts(root+'pyodide.js');
 const py=await loadPyodide({indexURL:root});
 await py.loadPackage(['opencv-python','numpy','pillow']);
 for(const name of ['engine','glitch_fx']){
   const response=await fetch(name+'.bin');
   if(!response.ok)throw Error('Missing effect module '+name);
   py.FS.writeFile('/home/pyodide/'+name+'.pyc',new Uint8Array(await response.arrayBuffer()));
 }
 const lensResponse=await fetch('glass_lens.py?v=glass1');
 if(!lensResponse.ok)throw Error('Missing Glass Lens module');
 py.FS.writeFile('/home/pyodide/glass_lens.py',await lensResponse.text());
 py.runPython(`
import json, numpy as np
from engine import apply_effect, _blend
from glass_lens import apply_glass_lens
MODES = {'source-over':'Normal','lighter':'Add','soft-light':'Soft Light','hard-light':'Hard Light','color-dodge':'Color Dodge'}
def process(rgba, mask, width, height, settings):
    layer=json.loads(settings)
    pixels=np.frombuffer(rgba.to_py(),dtype=np.uint8).reshape(height,width,4).copy()
    rgb=np.ascontiguousarray(pixels[:,:,:3])
    blend=layer['blend']
    mode=MODES.get(blend,blend.title())
    if layer['type']=='glass_lens':
        out=apply_glass_lens(rgb,layer['params'],layer['opacity']/100,mode,_blend)
    else:
        effect=apply_effect(rgb,layer['type'],layer['params'],layer['seed'],external_depth=layer['mask'] and layer['type'] in ('g_depth','g_selective'))
        out=_blend(rgb,effect,layer['opacity']/100,mode)
    if layer['mask']:
        m=np.frombuffer(mask.to_py(),dtype=np.uint8).reshape(height,width,4).astype(np.float32)
        weights=(m[:,:,:3] @ np.array([.299,.587,.114],dtype=np.float32)) / 255
        if m[:,:,3].min()<255: weights=m[:,:,3]/255
        if layer['invert']: weights=1-weights
        weights=weights[:,:,None]
        mixed=np.clip(rgb*(1-weights)+out*weights,0,255)
        out=(np.rint(mixed) if layer['type']=='glass_lens' else mixed).astype(np.uint8)
    pixels[:,:,:3]=out
    return pixels.flatten()
`);
 return py.globals.get('process');
}
onmessage=async({data:d})=>{
 try{
   if (!engine) engine=initialize().catch(e=>{engine=null;throw e});
   const process=await engine, result=process(d.rgba,d.mask,d.w,d.h,JSON.stringify(d.layer));
   let buf;
   try{buf=result.toJs().slice().buffer}finally{result.destroy()}
   postMessage({id:d.id,buffer:buf},[buf]);
 }catch(e){postMessage({id:d.id,error:String(e.message||e)})}
};
