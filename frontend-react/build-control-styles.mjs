// Compile the classes used by the registry files. Do not ship a global reset.
import {compile} from '@tailwindcss/node';
import {Scanner} from '@tailwindcss/oxide';
import postcss from 'postcss';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const base=fileURLToPath(new URL('./',import.meta.url));
export function controlStyles(){
  return {
    name:'site-control-utilities',
    resolveId(id){if(id==='virtual:control-styles')return '\0'+id;},
    async load(id){
      if(id!=='\0virtual:control-styles')return;
      const files=['pristine/glass-toast','glass-button','glass-layer','glass-action-button','glass-tabs','glass-dropdown-menu',
        'glass-button-group','glass-date-reel','glass-accordion','glass-dialog','glass-input','pristine/glass-badge','glass-popover','controls/Switch','controls/Checkbox'];
      const scan=new Scanner({sources:[]});
      const candidates=scan.scanFiles(files.map(name=>({extension:'tsx',content:readFileSync(base+'src/vendor/liquid-glass/'+name+'.tsx','utf8')})));
      // The site chooses light and dark surfaces independently of the OS theme.
      const compiler=await compile('@import "tailwindcss/theme.css";@custom-variant dark (&:where(.dark,.dark *));@tailwind utilities;',{base,onDependency(){}});
      const root=postcss.parse(compiler.build(candidates));
      root.walkRules(rule=>{
        if(rule.parent.type==='rule'||rule.selector.includes('&')||rule.parent.name==='keyframes')return;
        if(rule.selector.includes(':root'))rule.selector='.lg-kit';
        else if(rule.selector.startsWith('*,')||rule.selector.startsWith('*, '))rule.selector='.lg-kit,.lg-kit *';
        else rule.selectors=rule.selectors.map(s=>':where(.lg-kit,.lg-kit *)'+s);
      });
      const css=await import('esbuild').then(e=>e.transform(root.toString(),{loader:'css',minify:true,target:['chrome109','safari16.4']}));
      return 'export default '+JSON.stringify(css.code);
    }
  };
}
