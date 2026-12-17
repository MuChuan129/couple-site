
/* The official spring, shape, and press/return logic are unchanged. Only its
   two ambient image sources are substituted with local, data-free paper. */
export const restrictTimelineGlass = {
  name:'timeline-popup-synthetic-paper-only',
  enforce:'pre',
  transform(content,id){
    if(!id.replaceAll('\\','/').endsWith('/src/vendor/liquid-glass/glass-popup.tsx')) return;
    let code=content;
    const once=(a,b)=>{
      if(code.split(a).length!==2)throw Error('Unrecognized official Popover boundary: '+a.slice(0,90));
      code=code.replace(a,()=>b);
    };
    const partition=(begin,end,replacement)=>{
      const i=code.indexOf(begin),j=code.indexOf(end,i);
      if(i<0||j<i||code.split(begin).length!==2||code.split(end).length!==2)throw Error('Official Popover sampling boundary changed');
      code=code.slice(0,i)+replacement+code.slice(j);
    };
    once("import { drawAround, drawDom } from './dom-snapshot'","");
    partition("            const found = { pinned: [] as Element[], touched: false, loose: false }",
      "            page.rigid = !found.loose && !found.touched",
      [
        "            // Fill only a synthetic warm paper; the live page is never copied or searched.",
        "            page.ctx.save()",
        "            page.ctx.setTransform(1, 0, 0, 1, 0, 0)",
        "            const paper = page.ctx.createLinearGradient(0, 0, target.width, target.height)",
        "            paper.addColorStop(0, '#faf7ee')",
        "            paper.addColorStop(1, '#e7e9e2')",
        "            page.ctx.fillStyle = paper",
        "            page.ctx.fillRect(0, 0, target.width, target.height)",
        "            page.ctx.restore()",
        "            page.pinned = []",
        "",
      ].join('\n'));
    once("            page.rigid = !found.loose && !found.touched","            page.rigid = true");
    partition("      drawAround(around, document.body,", "        onStale: dirty,\n      })",
      [
        "      around.save()",
        "      around.setTransform(1, 0, 0, 1, 0, 0)",
        "      const W = around.canvas.width, H = around.canvas.height",
        "      const rim = around.createLinearGradient(0, 0, W, H)",
        "      rim.addColorStop(0, '#faf7ee')",
        "      rim.addColorStop(1, '#e7e9e2')",
        "      around.fillStyle = rim",
        "      around.fillRect(0, 0, W, H)",
        "      around.restore()",
        "",
      ].join('\n'));
    once("        onStale: dirty,\n      })","");
    once("    const s = engine.resolveColor(surfaceColorOf(host.parentElement))","    const s = engine.resolveColor('#f4f1e8')");
    once("      const cut = !!g && !!inset && out > 0 && inset.some((v) => v > 0.5)", "      const cut = !!g && !!inset && out > 0 && inset.some((v) => v > 0.5)\n      // The session menu waits for its actual drawn shape, not a guessed delay.\n      if (content?.hasAttribute('data-session-guard')) {\n        const ready = content.hasAttribute('data-open') && !!inset && inset.every((v) => v <= 0.5) && s.parted\n        if (ready !== content.hasAttribute('data-session-rows-ready')) content.toggleAttribute('data-session-rows-ready', ready)\n      }");
    // Upstream CSS fallback normally blurs what is behind it. Use a solid
    // fallback from site CSS instead, including on a graphics device loss.
    code=code.replace(/(?:-webkit-)?backdrop-filter\s*:[^;}]+/g,'');
    const live=code.split('\n').filter(l=>!l.trim().startsWith('//')).join('\n');
    if(/dom-snapshot|document\.body|\bdrawAround\(|\bdrawDom\(|\bnew Image\(|\bgetImageData\(|backdrop-filter\s*:/.test(live)){
      throw Error('Refusing to build a popup with ambient sample access');
    }
    return {code,map:null};
  },
  generateBundle(){
    const files=[...this.getModuleIds()];
    if(!files.some(id=>id.endsWith('/glass-popup.tsx'))||
       !files.some(id=>id.endsWith('/glass-popover.tsx'))||
       files.some(id=>/(?:dom-snapshot|glass-sweep|glass-gather|glass-wave-renderer)\.ts$/.test(id))){
      throw Error('Unexpected official timeline Popover graph');
    }
  },
};
