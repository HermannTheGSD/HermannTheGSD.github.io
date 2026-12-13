'use strict';
importScripts('engine.js');
let engine;
async function load(name){const r=await fetch(name);if(!r.ok)throw Error('Could not load the image engine (HTTP '+r.status+').');return WebAssembly.compile(await r.arrayBuffer());}
const ready=(async()=>{let module;try{module=await load('restore.wasm')}catch(e){if(!(e instanceof WebAssembly.CompileError))throw e;module=await load('restore-compat.wasm')}engine=new ShepEngine.Engine(module);})();
// Attach a handler immediately, even when the first request arrives later.
ready.catch(()=>{});
self.onmessage=async({data:{id,op,params,body}})=>{
 try{await ready;let result;
  if(op==='init')result={ready:true};
  else if(op==='open')result=engine.open(params.w,params.h,body);
  else if(op==='render')result=engine.render(params,body);
  else if(op==='import'){engine.import(body);result={ok:true};}
  else throw Error('Unknown operation.');
  self.postMessage({id,result},result instanceof Uint8Array?[result.buffer]:[]);
 }catch(error){self.postMessage({id,error:error.message||String(error)});}
};
