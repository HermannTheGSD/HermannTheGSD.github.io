import {canvas,size,depthCanvas,render} from './engine.js';
const MODEL='onnx-community/depth-anything-v2-small';
const CDN='https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
const images=new Map();let lib,estimator,device;let chain=Promise.resolve();
const send=(id,message,extra={})=>postMessage({id,message,...extra});
async function load(id,backend){
 lib ||= await import(CDN);const {env,pipeline}=lib;env.allowLocalModels=false;env.useBrowserCache=true;
 // GitHub Pages does not require cross-origin isolation; single-thread WASM works without it.
 env.backends.onnx.wasm.numThreads=1;env.backends.onnx.wasm.proxy=false;
 send(id,'Loading AI model ('+backend.toUpperCase()+')…');
 const p=await pipeline('depth-estimation',MODEL,{device:backend,dtype:backend==='webgpu'?'fp32':'q8',revision:'0d8d94ea44f483e26c9c33dad1a97c453ef9b80c',progress_callback:e=>{if(e.status==='progress'&&Number.isFinite(e.progress))send(id,'Downloading '+(e.file||'AI model')+'…',{percent:e.progress});}});
 estimator=p;device=backend;
}
async function getDepth(record,id){if(record.depth)return record.depth;
 const [w,h]=size(record.source.width,record.source.height,518),c=canvas(w,h),ctx=c.getContext('2d');ctx.drawImage(record.source,0,0,w,h);const rgba=ctx.getImageData(0,0,w,h).data,rgb=new Uint8ClampedArray(w*h*3);for(let i=0,j=0;i<rgba.length;i+=4,j+=3){rgb[j]=rgba[i];rgb[j+1]=rgba[i+1];rgb[j+2]=rgba[i+2];}
 async function attempt(backend){if(!estimator)await load(id,backend);send(id,'Estimating depth ('+device.toUpperCase()+')…');const result=await estimator(new lib.RawImage(rgb,w,h,3));if(!result.depth?.data||!result.depth.width||!result.depth.height)throw Error('Invalid model output.');record.depth=depthCanvas(result.depth);return record.depth;}
 try{return await attempt(device||((self.navigator.gpu)?'webgpu':'wasm'));}catch(e){if(device==='wasm'||(!device&&!self.navigator.gpu))throw e;send(id,'GPU unavailable; switching to CPU…');try{await estimator?.dispose();}catch{}estimator=null;device='wasm';return await attempt('wasm');}
}
async function handle({id,key,mode,file,controls}){
 if(mode==='close'){images.delete(key);return;}
 if(mode==='source'){
  if(file.size>35*1024*1024)throw Error('File exceeds the 35 MB limit.');
  const bitmap=await createImageBitmap(file);try{const [w,h]=size(bitmap.width,bitmap.height),c=canvas(w,h),ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(bitmap,0,0,w,h);const blob=await c.convertToBlob({type:'image/png'});images.set(key,{source:c,depth:null});postMessage({id,result:{blob,w,h,scaled:w!==bitmap.width||h!==bitmap.height}});}finally{bitmap.close();}return;
 }
 const record=images.get(key);if(!record)throw Error('Image is no longer open.');
 const bypass=mode!=='depth'&&(controls.original||(controls.blur<=-100&&!controls.highlight));const d=bypass?null:await getDepth(record,id);send(id,'Rendering locally…');const c=render(record.source,d,controls,mode);const blob=await c.convertToBlob({type:mode==='preview'||mode==='transfer'?'image/png':'image/jpeg',quality:1});postMessage({id,result:{blob,w:record.source.width,h:record.source.height}});
}
self.onmessage=e=>{const data=e.data;chain=chain.then(()=>handle(data)).catch(err=>{postMessage({id:data.id,error:err?.message||String(err)});});};
