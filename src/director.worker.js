import variant from '@jitl/quickjs-wasmfile-release-sync';
import wasm from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import {newVariant} from 'quickjs-emscripten-core';
import {compile} from './director-vm.js';
self.onmessage=async({data})=>{
  try{self.postMessage({frames:await compile(data,newVariant(variant,{wasmLocation:wasm}))});}
  catch(e){self.postMessage({error:e.message||'Cannot build the preview.'});}
};
