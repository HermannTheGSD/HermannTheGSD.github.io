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
 py.runPython(`
import json, numpy as np
from engine import apply_effect, _blend
MODES = {'source-over':'Normal','lighter':'Add','soft-light':'Soft Light','hard-light':'Hard Light','color-dodge':'Color Dodge'}
def process(rgba, mask, width, height, settings):
    layer=json.loads(settings)
    pixels=np.frombuffer(rgba.to_py(),dtype=np.uint8).reshape(height,width,4).copy()
    rgb=np.ascontiguousarray(pixels[:,:,:3])
    effect=apply_effect(rgb,layer['type'],layer['params'],layer['seed'],external_depth=layer['mask'] and layer['type'] in ('g_depth','g_selective'))
    blend=layer['blend']
    out=_blend(rgb,effect,layer['opacity']/100,MODES.get(blend,blend.title()))
    if layer['mask']:
        m=np.frombuffer(mask.to_py(),dtype=np.uint8).reshape(height,width,4).astype(np.float32)
        weights=(m[:,:,:3] @ np.array([.299,.587,.114],dtype=np.float32)) / 255
        if m[:,:,3].min()<255: weights=m[:,:,3]/255
        if layer['invert']: weights=1-weights
        weights=weights[:,:,None]
        out=np.clip(rgb*(1-weights)+out*weights,0,255).astype(np.uint8)
    pixels[:,:,:3]=out
    return pixels.flatten()
`);
 return py.globals.get('process');
}
onmessage=async({data:d})=>{
 try{
   engine||=initialize().catch(e=>{engine=null;throw e});
   const process=await engine, result=process(d.rgba,d.mask,d.w,d.h,JSON.stringify(d.layer));
   let buf;
   try{buf=result.toJs().slice().buffer}finally{result.destroy()}
   postMessage({id:d.id,buffer:buf},[buf]);
 }catch(e){postMessage({id:d.id,error:String(e.message||e)})}
};
