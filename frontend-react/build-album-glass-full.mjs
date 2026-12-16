import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { build } from 'vite';

const locate = part => fileURLToPath(new URL(part, import.meta.url));
export const notices = ['src/vendor/liquid-glass/LICENSE', 'node_modules/react/LICENSE',
  'node_modules/@ui-sdk/react/LICENSE', 'src/vendor/hugeicons/LICENSE']
  .map(part => readFileSync(locate(part), 'utf8').trim()).join('\n\n');

// Retain upstream GLSL/shape/physics, but never synchronously wait for a cold program.
export const asyncAlbumWebGL = {
  name:'album-nonblocking-webgl',
  enforce:'pre',
  transform(code,id) {
    if (!id.replaceAll('\\','/').endsWith('/src/vendor/liquid-glass/engine.ts')) return;
    const once = (from,to) => {
      if (code.split(from).length !== 2) throw new Error('Upstream WebGL initialization changed');
      code=code.replace(from,()=>to);
    };
    once('function createEngine(): GlassEngine | null {',
      'async function createEngine(): Promise<GlassEngine | null> {');
    once("  if (!gl) return null\n  const compile = (type: number, src: string) => {",
      "  if (!gl) return null\n" +
      "  const parallel = gl.getExtension('KHR_parallel_shader_compile')\n" +
      "  if (!parallel) return null\n" +
      "  const compile = (type: number, src: string) => {");
    once('  gl.linkProgram(program)\n  // A shader',
      '  gl.linkProgram(program)\n' +
      '  const linkDeadline = performance.now() + 12000\n' +
      '  while (!gl.isContextLost() && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {\n' +
      '    if (performance.now() >= linkDeadline) return null\n' +
      '    await new Promise(resolve => setTimeout(resolve, 32))\n' +
      '  }\n' +
      '  if (gl.isContextLost()) return null\n  // A shader');
    once('  const mixerOf = () => {\n    if (mixer !== undefined) return mixer\n    mixer = null\n' +
      '    const shader = compile(gl.FRAGMENT_SHADER, MIX)\n    const mixing = gl.createProgram()\n' +
      '    const fbo = gl.createFramebuffer()\n    if (!shader || !mixing || !fbo) return null\n' +
      '    gl.attachShader(mixing, vs)\n    gl.attachShader(mixing, shader)\n' +
      "    // The one triangle both programs draw is read from the same place.\n    gl.bindAttribLocation(mixing, attr, 'a')\n" +
      '    gl.linkProgram(mixing)\n    if (!gl.getProgramParameter(mixing, gl.LINK_STATUS)) return null',
      '  let mixDraft: { program: WebGLProgram; fbo: WebGLFramebuffer } | undefined\n' +
      '  const mixerOf = () => {\n    if (mixer !== undefined) return mixer\n' +
      '    if (!mixDraft) {\n' +
      '      const shader = compile(gl.FRAGMENT_SHADER, MIX)\n      const program = gl.createProgram()\n' +
      '      const fbo = gl.createFramebuffer()\n      if (!shader || !program || !fbo) return (mixer = null)\n' +
      "      gl.attachShader(program, vs)\n      gl.attachShader(program, shader)\n      gl.bindAttribLocation(program, attr, 'a')\n" +
      '      gl.linkProgram(program)\n      mixDraft = { program, fbo }\n    }\n' +
      '    const { program: mixing, fbo } = mixDraft\n' +
      '    if (!gl.getProgramParameter(mixing, parallel.COMPLETION_STATUS_KHR)) return null\n' +
      '    mixer = null\n    mixDraft = undefined\n' +
      '    if (gl.isContextLost() || !gl.getProgramParameter(mixing, gl.LINK_STATUS)) return null');
    once('  /** A fade that has run its time: the new picture is the one the glass reads. */',
      '  mixerOf()\n  /** A fade that has run its time: the new picture is the one the glass reads. */');
    const start=code.indexOf('let engine: GlassEngine | null | undefined');
    if(start<0 || !code.slice(start).includes('if (engine === undefined) engine = createEngine()')) throw new Error('Upstream shared engine contract changed');
    code=code.slice(0,start) + [
      'let engine: GlassEngine | null | undefined',
      'let preparingAlbumEngine: Promise<void> | undefined',
      'export function prepareAlbumGlassEngine() {',
      '  if (typeof window === "undefined" || engine !== undefined) return Promise.resolve()',
      '  return preparingAlbumEngine ??= createEngine().then(',
      '    candidate => { engine = candidate },',
      '    () => { engine = null },',
      '  )',
      '}',
      'export function getGlassEngine(): GlassEngine | null { return engine ?? null }',
      '',
    ].join('\n');
    return {code,map:null};
  },
};
export const restrictClearMaterial = {
  name:'album-privacy-pure-paper',
  enforce:'pre',
  transform(code,id) {
    if (!id.replaceAll('\\','/').endsWith('/src/vendor/liquid-glass/glass-layer.tsx')) return;
    const once = (from,to) => {
      if (code.split(from).length !== 2) throw new Error('Upstream glass sampling changed; refuse the album build');
      code = code.replace(from,()=>to);
    };
    once("import { drawAround, drawDom } from './dom-snapshot'",
      "import { albumOpticsFor, drawNeutralPaper, mirrorNeutralPaper } from '../../album-paper-optics'");
    once("              drawAround(around, (backdrop ? host.closest(backdrop) : null) ?? document.body, box, reach, {\n                skip: (el) => el === host || el.hasAttribute('data-glass-skip') || (!!except && el.matches(except)),\n                onStale: dirty,\n              })",
      "              const geometry = albumOpticsFor(host)\n              if (geometry) mirrorNeutralPaper(around, geometry, box, reach)");
    once("          const s = engine.resolveColor(surfaceColorOf(host.parentElement))",
      "          const s = engine.resolveColor('#f3f1e9')");
    once("                  const root = (backdrop ? host.closest(backdrop) : null) ?? document.body",
      "                  const geometry = albumOpticsFor(host)\n                  if (!geometry) return false");
    const start = code.indexOf('                    drawDom(pc2, root, {');
    const end = code.indexOf('                    page.pinned = found.pinned',start);
    if (start<0 || end<0 || code.indexOf('                    drawDom(pc2, root, {',start+1)>=0) throw new Error('Upstream drawing contract changed');
    code = code.slice(0,start) + "                    drawNeutralPaper(pc2, geometry, { origin: { left: lx, top: ly }, region: reach })\n" + code.slice(end);
    if (/dom-snapshot|document\.body|\bdrawDom\(|\bdrawAround\(/.test(code.split('\n').filter(line=>!line.trim().startsWith('//')).join('\n'))) {
      throw new Error('Private-page sampling is not allowed in the album build');
    }
    return {code,map:null};
  },
  generateBundle() {
    const modules = Array.from(this.getModuleIds());
    if (!modules.some(id=>id.endsWith('/glass-button.tsx')) ||
         !modules.some(id=>id.endsWith('/album-paper-optics.js')) ||
         modules.some(id=>id.includes('dom-snapshot.ts'))) {
      throw new Error('Unexpected album glass graph: require the official button, forbid page snapshot');
    }
  },
};

if(process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await build({
  root: locate('./'),
  configFile: false,
  publicDir: false,
  envDir: false,
  plugins: [restrictClearMaterial,asyncAlbumWebGL],
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  esbuild: { jsx: 'automatic', legalComments: 'eof' },
  build: {
    outDir: locate('./dist-album-glass-full/'),
    emptyOutDir: false,
    minify: 'esbuild',
    target: 'es2022',
    sourcemap: false,
    rollupOptions: { output: { banner: '/*!\n' + notices + '\n*/' } },
    lib: {
      entry: locate('./src/album-glass-full.jsx'),
      name: 'CoupleAlbumFullGlass',
      fileName: () => 'album-glass-full.js',
      formats: ['iife'],
    },
  },
});
