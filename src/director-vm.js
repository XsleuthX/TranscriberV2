import {newQuickJSWASMModuleFromVariant} from 'quickjs-emscripten-core';
import {scriptFor,validatePlan,validateFrame,fps} from './director.js';

export async function compile(p,variant){
  validatePlan(p);
  const module=await newQuickJSWASMModuleFromVariant(variant);
  const ctx=module.newContext(),deadline=Date.now()+6500;
  ctx.runtime.setMemoryLimit(32*1024*1024);
  ctx.runtime.setMaxStackSize(384*1024);
  ctx.runtime.setInterruptHandler(()=>Date.now()>deadline);
  const locations=[];
  const run=(js,read=false)=>{
    const result=ctx.evalCode(js,'animation.js');
    if(result.error){
      let detail='Scene stopped. Try a simpler animation.';
      try{
        const value=result.error;
        if(ctx.typeof(value)==='object'&&!ctx.eq(value,ctx.null)){
          const readField=key=>ctx.getProp(value,key).consume(h=>ctx.typeof(h)==='string'?ctx.getString(h):'');
          detail=readField('message').slice(0,280)||detail;
          const line=Number(readField('stack').match(/animation\.js:(\d+)/)?.[1]);
          const where=locations.find(x=>line>=x.start&&line<=x.end);
          if(where)detail=where.name+' line '+(line-where.start+1)+' · '+detail;
        }else if(ctx.typeof(value)==='string')detail=ctx.getString(value)||detail;
      }finally{result.error.dispose();}
      throw Error(detail.slice(0,280));
    }
    try{
      if(read){
        if(ctx.typeof(result.value)!=='string')throw Error('Invalid scene output.');
        return ctx.getString(result.value);
      }
    }finally{result.value.dispose();}
  };
  try{
    run(scriptFor(p,locations));
    const n=Math.round(p.duration*fps),frames=[],identities=new Map();
    let size=0;
    for(let i=0;i<n;i+=10){
      const count=Math.min(10,n-i);
      const raw=run('batch('+i+','+count+')',true);
      size+=raw.length;
      if(size>12500000||raw.length>500000)throw Error('Too much geometry. Shorten the animation or reduce the object count.');
      const chunk=JSON.parse(raw);
      if(!Array.isArray(chunk)||chunk.length!==count)throw Error('Unexpected frame count.');
      for(const list of chunk){
        try{frames.push(validateFrame(list,identities,p.assets));}
        catch(e){throw Error('Frame '+(frames.length+1)+' ('+(frames.length/fps).toFixed(2)+'s) · '+e.message);}
      }
    }
    return frames;
  }finally{ctx.dispose();}
}
