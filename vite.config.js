import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import {build as bundle} from 'esbuild';
function creativeWorker(){
  const id='virtual:creative-worker';
  return {name:'creative-worker',resolveId(name){if(name===id)return '\0'+id;},
    async load(name){
      if(name!=='\0'+id)return;
      const out=await bundle({entryPoints:['src/native-worker.js'],bundle:true,write:false,
        platform:'browser',target:'es2022',format:'iife',minify:true,legalComments:'inline',
        define:{'process.env.NODE_ENV':'"production"'}});
      this.addWatchFile(process.cwd()+'/src/native-worker.js');
      return 'export default '+JSON.stringify(out.outputFiles[0].text);
    }};
}
import { iconikPlugin } from './server/iconik.js';
import { mediaMiddleware } from './server/media.js';
import { providerMiddleware } from './server/providers.js';
import { collaborationMiddleware } from './server/collaboration.js';
function apiPlugin(env) {
  const media = mediaMiddleware(env), providers = providerMiddleware(env), collaboration = collaborationMiddleware(env);
  const setup = server => {
    if(server.httpServer)collaboration.attach(server.httpServer,()=>true,true);
    server.middlewares.use(media); server.middlewares.use(providers); server.middlewares.use(collaboration);
    server.httpServer?.once('close', () => { void media.close(); collaboration.close(); });
  };
  return { name: 'transcriber-api', configureServer: setup, configurePreviewServer: setup };
}
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  return { worker:{format:'es'}, plugins: [creativeWorker(), react(), iconikPlugin(env), apiPlugin(env)], server: { port: 5173, open: true }, build: { outDir: 'dist' } };
});
