import {controlStyles} from './build-control-styles.mjs';
import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { asyncAlbumWebGL, restrictClearMaterial, notices } from './build-album-glass-full.mjs';

import { restrictTimelineGlass } from './timeline-popup-privacy.mjs';

const locate=part=>fileURLToPath(new URL(part,import.meta.url));
// Use the registry Toast and Badge unchanged. Page capture is unavailable in this build.
const pristineComponents={
  name:'private-site-components',
  enforce:'pre',
  resolveId(id,importer){
    if(!importer?.includes('/liquid-glass/pristine/'))return;
    if(id==='./dom-snapshot')return '\0disabled-backdrop';
    if(id==='./glass-gather')return '\0disabled-gather';
    if(['./glass-layer','./glass-button','./engine'].includes(id))
      return this.resolve(id,locate('src/vendor/liquid-glass/glass-toast.tsx'),{skipSelf:true});
  },
  load(id){
    if(id==='\0disabled-backdrop')return 'export function drawDom(){} export function drawAround(){}';
    if(id==='\0disabled-gather')return 'export const canGather=()=>false,GATHER={in:0};export function gatherPage(){throw Error("Page capture is disabled")}';
  },
};
// A native dialog paints above the document. Two buttons with overlapping
// screen coordinates can only share a glass edge on the same personal surface.
// Keep the vendor source, shader and same-layer cohesion calculation unchanged.
const personalDialogBoundary={
  name:'personal-dialog-glass-boundary',
  enforce:'pre',
  transform(code,id){
    if(!id.replaceAll('\\','/').endsWith('/src/vendor/liquid-glass/engine.ts'))return;
    const join='if (k > 0.05) found.push({ b, gap, k, join:';
    if(code.split(join).length!==2)throw Error('Glass button neighbour selection changed');
    return {code:code.replace(join,
      "if (k > 0.05 && a.host.closest('#privatePersonalSpace dialog') === b.host.closest('#privatePersonalSpace dialog')) found.push({ b, gap, k, join:"),map:null};
  },
};
const restrictNavLens={
  name:'nav-lens-public-track-only',
  enforce:'pre',
  transform(code,id) {
    if(!id.replaceAll('\\','/').endsWith('/src/vendor/liquid-glass/glass-lens.tsx'))return;
    const once=(from,to)=>{
      if(code.split(from).length!==2)throw Error('Upstream GlassLens source changed: '+from.slice(0,90));
      code=code.replace(from,()=>to);
    };
    const range=(from,to,replacement)=>{
      if(code.split(from).length!==2||code.split(to).length!==2)throw Error('Upstream lens boundary changed');
      const start=code.indexOf(from),end=code.indexOf(to,start);
      if(end<start)throw Error('Lens boundary ordering changed');
      code=code.slice(0,start)+replacement+code.slice(end);
    };
    once("import { drawAround } from './dom-snapshot'",
      "import { paintPublicNav, mirrorOnlyNavPaper, navigationPaper } from '../../nav-track-optics'\nimport { bindNavigationDrag } from '../../nav-mouse-drag'");
    range('const svgCache = new WeakMap', 'export type GlassLensProps', '');
    once("      root.style.touchAction = vertical ? 'pan-x' : 'pan-y'",
      '      // Existing link gestures are deliberately left entirely to the browser.');
    once("      const s = engine.resolveColor(surfaceColorOf(root.parentElement))",
      "      const s = engine.resolveColor(navigationPaper(root))");
    range("              paintOptions(back, front, root, selectedColor, through,", "            refract: lerp(6, 37, pc)",
      "              paintPublicNav(back, root)\n            },\n");
    range("              drawAround(around, document.body,", "          screenX: box.left + mx.x,",
      "              mirrorOnlyNavPaper(around, root, { width: root.offsetWidth + 2*padX, height: root.offsetHeight + padTop + padBottom }, reach)\n            },\n          },\n");
    once("      [...root.querySelectorAll<HTMLElement>('[role=\"radio\"], [role=\"tab\"]')].map((el) => {",
      "      [...root.querySelectorAll<HTMLElement>(':scope > a[href^=\"#\"], :scope > button[data-album-mode], :scope > [role=\"radio\"]')].map((el) => {");
    once('    let active = false', '    let active = false\n    let contextMissing = false');
    once('        if (!active || !target) return null\n        // Glass that appears',
      '        if (!target || contextMissing) return null\n        // Glass that appears');
    once('        const pc = clamp(press.x)',
      '        const pc = active ? clamp(press.x) : 0.24');
    once("        if (!active || 'glassMoving' in root.dataset) return\n        root.dataset.glassMoving = ''\n        root.dataset.glassTraveling = ''",
      "        if (!target || contextMissing) return\n        if (!active) {\n          root.dataset.glassResting = ''\n          return\n        }\n        if ('glassMoving' in root.dataset) return\n        delete root.dataset.glassResting\n        root.dataset.glassMoving = ''\n        root.dataset.glassTraveling = ''");
    once('      lost: () => {\n        clearTimeout(holdTimer)',
      '      lost: () => {\n        contextMissing = true\n        delete root.dataset.glassResting\n        clearTimeout(holdTimer)');
    once('      if (same) return',
      '      if (same) {\n        if (!slide && !active) { view.dirty = true; engine.wake() }\n        return\n      }');
    once('        target = next\n        if (active && !pressed) stop()\n        return',
      '        target = next\n        if (active && !pressed) stop()\n        if (!active && target) place(target)\n        if (!target) delete root.dataset.glassResting\n        view.dirty = true\n        engine.wake()\n        return');
    once('    const mo = new MutationObserver(() => syncOrientation())',
      '    const mo = new MutationObserver(() => { syncOrientation(); if (!active) sync(false) })');
    once("    mo.observe(root, { attributes: true, attributeFilter: ['aria-orientation', 'data-orientation'] })",
      "    mo.observe(root, { attributes: true, attributeFilter: ['aria-orientation', 'data-orientation'] })\n" +
      "    const header = root.closest('#spaceHeader')\n" +
      "    if (header) mo.observe(header, { attributes: true, attributeFilter: ['data-mood-theme', 'data-mood-tone'] })");
    once('      view.visible = entry.isIntersecting',
      '      view.visible = entry.isIntersecting\n      if (view.visible) { view.dirty = true; engine.wake() }');
    range("    // Press, drag, release.", "    const mo = new MutationObserver", [
      '    const unbindNavigationDrag = bindNavigationDrag(root, {',
      '      available: () => !!target && !contextMissing && view.visible && !reduced.matches,',
      '      follow: (point, origin) => {',
      '        if (!target || contextMissing) return',
      '        if (!pressed) {',
      '          const list = options()',
      '          const item = nearest(origin.x, origin.y, list)',
      '          if (item) place(clampGoal(origin.x, origin.y, list, item, target.r))',
      '          pressed = active = true',
      '          apart = leaving = false',
      '          bud.x = 1; bud.v = 0',
      '        }',
      '        dragX = point.x',
      '        engine.wake()',
      '      },',
      '      release: (destination) => {',
      '        if (!pressed) return',
      '        const item = destination ? options().find(option => option.el === destination) : null',
      '        if (item && target) target = { x:item.x, y:item.y, w:item.w, h:item.h, r:target.r }',
      '        pressed = false; apart = leaving = false',
      '        dragX = dragY = null',
      '        engine.wake()',
      '      },',
      '    })',
      '    syncOrientation()',
      '',
    ].join('\n'));
    range("      root.removeEventListener('pointerdown', onDown)", "      syncRef.current = null",
      '      unbindNavigationDrag()\n      fade?.cancel()\n      delete root.dataset.glassResting\n');
    once('        ref={canvasRef}\n        aria-hidden','        ref={canvasRef}\n        data-space-nav-lens=""\n        aria-hidden');
    const live=code.split('\n').filter(line=>!line.trim().startsWith('//')).join('\n');
    if(/dom-snapshot|document\.body|drawAround\(|paintOptions\(|new Image\(|\.click\(|root\.addEventListener|\.touchAction\s*=/.test(live)){
      throw Error('Unsafe ambient page sampling or link-event override was left in the navigation lens');
    }
    return {code,map:null};
  },
  generateBundle(){
    const modules=Array.from(this.getModuleIds());
    if(!modules.some(id=>id.endsWith('/glass-lens.tsx')) ||
       !modules.some(id=>id.endsWith('/nav-track-optics.js')) ||
       modules.some(id=>/(?:dom-snapshot\.ts|glass-counter\.tsx)$/.test(id))){
      throw Error('Unexpected navigation optics graph');
    }
  },
};

const markAlbumSelect={
  name:'album-select-scoped-classes',
  enforce:'pre',
  transform(code,id){
    if(!id.endsWith('glass-select.tsx'))return;
    const anchor='      <SelectContent';
    if(code.split(anchor).length!==2)throw Error('Official GlassSelect markup changed');
    // Keep modal lists in their native dialog's top layer rather than portalling to inert body.
    const signature="tempo, className = '' }: GlassSelectProps";
    if(code.split(signature).length!==2)throw Error('Official Select props changed');
    code=code.replace(signature,"tempo, className = '', container, travel, sideOffset }: GlassSelectProps");
    // Keep UI SDK Select/listbox semantics and use GlassMenu's original grow/reveal motion.
    const popup='useGlassPopup({ matchWidth: true, tempo })';
    if(code.split(popup).length!==2)throw Error('Official GlassSelect popup motion contract changed');
    code=code.replace(popup,"useGlassPopup({ matchWidth: true, opening: 'grow', tempo })");
    const offset='        sideOffset={12}';
    if(code.split(offset).length!==2)throw Error('Official GlassSelect side offset contract changed');
    code=code.replace(offset,'        sideOffset={sideOffset}');
    code=code.replace('      <SelectContent','      <SelectContent container={container} data-travel-basic-popup={travel ? "" : undefined}');
    return {code:code.replace(anchor,anchor+' data-album-basic-popup=""'),map:null};
  },
};

const restrictLoginAction={
  name:'login-action-auth-and-privacy',
  enforce:'pre',
  transform(code,id){
    if(!id.replaceAll('\\','/').endsWith('/src/vendor/liquid-glass/glass-action-button.tsx'))return;
    const privacyImport="import { sweepFrom, sweepPage, type SWEEP, type SweepFrom } from './glass-sweep'";
    const a=code.indexOf('    const turn = sweep === true');
    const end=code.indexOf("\n  }\n\n  const swap",a);
    if(code.split(privacyImport).length!==2||a<0||end<a)throw Error('Official ActionButton sweep contracts changed');
    code=code.slice(0,a)+'    return void work.then(land, fail)'+code.slice(end);
    code=code.replace(privacyImport,'').replace("import { flushSync } from 'react-dom'",'');
    const live=code.split('\n').filter(line=>!line.trim().startsWith('//')).join('\n');
    if(/sweepFrom\(|sweepPage\(|document\.body|glass-sweep|startViewTransition/.test(live))throw Error('Ambient snapshot allowed in login action');
    return {code,map:null};
  },
  generateBundle(){
    const graph=Array.from(this.getModuleIds());
    if(!graph.some(id=>id.endsWith('/glass-action-button.tsx'))||!graph.some(id=>id.endsWith('/glass-wave-model.ts'))||
       !graph.some(id=>id.endsWith('/glass-card.tsx'))||!graph.some(id=>id.endsWith('/glass-input.tsx'))||
       graph.some(id=>/(?:glass-sweep|glass-gather|glass-wave-renderer|dom-snapshot)\.ts$/.test(id))) {
      throw Error('Unsafe module included in the login build');
    }
  },
};
await build({
  root:locate('./'),configFile:false,publicDir:false,envDir:false,
  plugins:[controlStyles(),pristineComponents,asyncAlbumWebGL,personalDialogBoundary,restrictClearMaterial,restrictNavLens,restrictLoginAction,restrictTimelineGlass,markAlbumSelect],
  define:{'process.env.NODE_ENV':JSON.stringify('production')},
  esbuild:{jsx:'automatic',legalComments:'eof'},
  build:{
    outDir:locate('./dist-space-glass/'),emptyOutDir:false,minify:'esbuild',
    target:'es2022',sourcemap:false,
    modulePreload:false,
    rollupOptions:{
      input:locate('./src/space-glass-ui.jsx'),
      output:{entryFileNames:'album-glass.js',chunkFileNames:'glass-[name].js',banner:'/*!\n'+notices+'\n*/'}
    },
  },
});
