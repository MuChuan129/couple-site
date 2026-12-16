
export function updateAdminStatGlass(source, version){
  if(!/^[a-f0-9]{12}$/.test(version))throw Error('Unrecognized glass build hash');
  const loader=String.raw`
        function loadAdminGlassCards() {
            const scope = $('#overview .cards');
            const workspace = $('main.layout');
            if (!scope || !workspace || workspace.inert) return;
            const disabled = () => matchMedia('(prefers-reduced-motion: reduce)').matches ||
                matchMedia('(forced-colors: active)').matches || !window.WebGL2RenderingContext;
            let requested = false;
            const load = () => {
                if (requested || disabled() || document.hidden ||
                    workspace.inert || !scope.getClientRects().length) return;
                requested = true;
                watch?.disconnect();
                const script = document.createElement('script');
                script.src = '/album-glass.js?v=BUILD_HASH';
                script.async = true;
                document.head.append(script);
            };
            const watch = new IntersectionObserver(entries => {
                if (entries.some(entry => entry.isIntersecting)) load();
            }, {rootMargin:'30px'});
            watch.observe(scope);
        }
`.replace('BUILD_HASH', version);
  const mark="        $('#loadRetry').onclick = initialize;";
  if(source.split(mark).length!==2||source.includes('function loadAdminGlassCards'))throw Error('Unexpected admin init controller');
  const boot="                $('.layout').inert = false;";
  if(source.split(boot).length!==2)throw Error('Unexpected admin authorization gate');
  const guarded=loader.replace("            const watch = new IntersectionObserver", "            if (!('IntersectionObserver' in window)) return;\n            const watch = new IntersectionObserver");
  const next=source.replace(mark,()=>guarded+'\n'+mark)
    .replace(boot,()=>boot+'\n                loadAdminGlassCards();');
  for(const block of next.matchAll(/<script(?: [^>]*)?>([\s\S]*?)<\/script>/g))new Function(block[1]);
  return next;
}
