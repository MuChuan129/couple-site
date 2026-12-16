/**
 * Add the optional album views to this project's existing native, always
 * loaded frontend entry. Pure assembler: it does not run or publish itself.
 */
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const file=rel=>fileURLToPath(new URL(rel,import.meta.url));
const root=file('./');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fromPublic=name=>fs.readFileSync(file('../public/'+name));

function addGenerated(original,start,end,source){
  const lineBreak=original.includes('\r\n')?'\r\n':'\n';
  let content=original.replaceAll('\r\n','\n');
  const a=content.indexOf(start),b=content.indexOf(end);
  const block=start+'\n'+source+'\n'+end;
  if(a===-1&&b===-1)content=content.trimEnd()+'\n\n'+block+'\n';
  else {
    if(a<0||b<=a||content.split(start).length!==2||content.split(end).length!==2)
      throw Error('Ambiguous generated album view boundary');
    content=content.slice(0,a)+block+content.slice(b+end.length);
  }
  return Buffer.from(content.replaceAll('\n',lineBreak));
}
function pinAsset(html,name,value){
  const re=new RegExp('/'+name.replace('.','\\.')+'(?:\\?v=[^"\\s]+)?(?=")','g');
  const refs=html.match(re);
  if(refs?.length!==1)throw Error('Expected one original album asset URL: '+name);
  return html.replace(re,()=>value);
}

export async function assembleAlbumViewAssets(){
  const input=[
    "import { mountAlbumModes } from './src/album-view-modes.js';",
    "import { mountSwipeMode } from './src/album-swipe-mode.js';",
    "import { mountInkMode } from './src/album-ink-mode.js';",
    "const adapters=Object.freeze({swipe:mountSwipeMode,ink:mountInkMode});",
    "window.CoupleAlbumModes=Object.freeze({mountAlbumModes:options=>mountAlbumModes({...options,adapters})});",
  ].join('\n');
  const compiled=await build({
    stdin:{contents:input,resolveDir:root,sourcefile:'album-mode-static-entry.js'},
    bundle:true,write:false,format:'iife',platform:'browser',target:'es2022',
    minify:true,legalComments:'none',logLevel:'silent',metafile:true,
  });
  const expected=['album-mode-static-entry.js','album-view-modes.js','album-swipe-mode.js','album-ink-mode.js'];
  const sources=Object.keys(compiled.metafile.inputs).map(k=>k.split(/[\\/]/).at(-1));
  if(sources.length!==expected.length||expected.some(name=>!sources.includes(name))||
     Object.values(compiled.metafile.outputs).some(out=>out.imports.length)||compiled.outputFiles.length!==1)
    throw Error('Album display modes unexpectedly require another asset or dependency');
  const original={motion:fromPublic('motion.js'),css:fromPublic('space.css'),html:fromPublic('index.html')};
  const motion=addGenerated(original.motion.toString(),
    '/* Start generated album display modes. Sources: frontend-react/src/album-*-mode*.js. */',
    '/* End generated album display modes. */',compiled.outputFiles[0].text.trim());
  const viewCss=fs.readFileSync(file('./src/album-view-modes.css'),'utf8').replaceAll('\r\n','\n').trim();
  const css=addGenerated(original.css.toString(),
    '/* Start generated album display surfaces. Source: frontend-react/src/album-view-modes.css. */',
    '/* End generated album display surfaces. */',viewCss);

  const liveHtml=original.html.toString();
  if(!liveHtml.includes('CoupleAlbumModes')||(liveHtml.match(/id="albumBook"/g)||[]).length!==1||
     (liveHtml.match(/id="photoPeriod"/g)||[]).length!==1)
    throw Error('Expected the single original album book and its native mode bridge');
  const motionUrl='/motion.js?v=album-views-'+hash(motion).slice(0,12);
  const cssUrl='/space.css?v=album-views-'+hash(css).slice(0,12);
  const html=Buffer.from(pinAsset(pinAsset(liveHtml,'motion.js',motionUrl),'space.css',cssUrl));
  return {original,motion,css,html,motionUrl,cssUrl};
}
