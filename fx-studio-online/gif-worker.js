'use strict';
// Encode one full frame at a time using the existing local Pillow runtime.
const root=new URL('runtime/',self.location.href).href;
let encoder;
async function initialize(){
 importScripts(root+'pyodide.js');
 const py=await loadPyodide({indexURL:root});
 await py.loadPackage('pillow');
 py.runPython(`
from PIL import Image, GifImagePlugin

def encode_gif_frame(rgba, width, height, duration, first, repeats):
    rgb = Image.frombytes('RGBA', (width, height), bytes(rgba.to_py())).convert('RGB')
    palette = rgb.quantize(colors=256, method=Image.Quantize.MEDIANCUT)
    parts = []
    if first:
        info = {'duration': duration, 'optimize': False}
        if repeats != 1:
            info['loop'] = 0 if repeats == 0 else repeats - 1
        header, _ = GifImagePlugin.getheader(palette, info=info)
        parts.extend(header)
    parts.extend(GifImagePlugin.getdata(palette, duration=duration, disposal=1,
                                       include_color_table=not first))
    return b''.join(parts)
`);
 return py.globals.get('encode_gif_frame');
}
self.onmessage=async({data:d})=>{
 try{
   if (!encoder) encoder=initialize();
   const encode=await encoder;
   const result=encode(d.rgba,d.w,d.h,d.duration,d.first,d.repeats);
   let bytes;
   try{bytes=(result instanceof Uint8Array?result:result.toJs()).slice()}
   finally{if(typeof result.destroy==='function')result.destroy()}
   self.postMessage({buffer:bytes.buffer},[bytes.buffer]);
 }catch(e){self.postMessage({error:String(e.message||e)})}
};
