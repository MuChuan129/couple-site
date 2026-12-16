import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GlassButton } from './vendor/liquid-glass/glass-button';
import { GlassCard } from './vendor/liquid-glass/glass-card';
import './tailwind.css';
import './site.css';

const nav = {
  home: { label: '首页', hash: '#overview' },
  album: { label: '相册', hash: '#memories' },
};
const samplePhotos = [
  { title: '清晨窗边', date: '04.06', colors: ['#e4b69b', '#f8dfb6'] },
  { title: '树影午后', date: '04.18', colors: ['#82aca2', '#d3dfb7'] },
  { title: '回家路上', date: '05.08', colors: ['#c28da5', '#ecd0c3'] },
  { title: '静静的海', date: '05.21', colors: ['#7294a4', '#d7ddd1'] },
  { title: '晚风之前', date: '06.02', colors: ['#c88776', '#e5b3ac'] },
  { title: '去看月亮', date: '06.17', colors: ['#786985', '#cdb6c7'] },
];

const routeFromHash = () => location.hash === nav.album.hash ? 'album' : 'home';
function Arrow({ reverse = false }) {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
    {reverse ? <path d="M19 12H5m7-6-6 6 6 6" /> : <path d="M5 12h14m-7-6 6 6-6 6" />}
  </svg>;
}
function Bond() {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 28 22" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9.8 16 4.6 11A3 3 0 0 1 9 7l.8.8.8-.8a3 3 0 0 1 4.4 4z" />
    <path d="m18.2 16-5.2-5a3 3 0 0 1 4.4-4l.8.8.8-.8a3 3 0 0 1 4.4 4z" />
  </svg>;
}
function Cats() {
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 180 140" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
    <path d="M23 122v-46a67 67 0 0 1 134 0v46M29 122v-46a61 61 0 0 1 122 0v46M17 122h146m-128 6h110" strokeWidth="1.2" />
    <path d="M92 26a14 14 0 1 0 14 19 14 14 0 0 1-14-19Z" fill="#f5d9b3" strokeWidth=".85" />
    <path d="M56 48v9m-4.5-4.5h9m60-12v6m-3-3h6m7 16v4m-2-2h4" strokeWidth="1.65" />
    <path d="M60 121c-11-12-6-29 1-36-6-6-6-14-4-23l9 8q7-2 13 0l8-8c2 11 2 18-4 24q8 12 7 35Z" fill="#9c6273" strokeWidth="2" />
    <path d="M92 121c-1-13 1-26 8-35-7-7-6-16-5-27l10 8q7-2 14 0l9-9c2 11 2 19-5 28 10 16 10 28 2 35Z" fill="#f5d9b3" strokeWidth="2" />
    <path d="M60 116c-25 7-28-15-18-14 9 1 3 10 3 10m81 6c20 8 30-12 20-12-9 0-5 11 1 7" strokeWidth="2" />
  </svg>;
}

function Home({ onOpen, titleRef }) {
  return <div className="preview-view" id="preview-overview">
    <section className="preview-hero" aria-labelledby="preview-home-title">
      <div className="hero-copy">
        <p className="preview-kicker">情侣空间 · 试运行</p>
        <h1 id="preview-home-title" ref={titleRef} tabIndex={-1}>把两个人的日常，<br />留在这里。</h1>
        <p>用真正的 Liquid Glass 按钮，试一下新版首页到相册的手感。相片和名字都是示意，原来的情侣站继续照常使用。</p>
      </div>
      <div className="sample-glass-stage">
        <div className="sample-slip" aria-hidden="true"><span>春日手账</span></div>
        <div className="sample-slip" aria-hidden="true"><span>两人的相册</span></div>
        <div className="sample-slip" aria-hidden="true"><span>留一点暖光</span></div>
        <GlassButton className="sample-action" size="lg" tint={0.27} icon={<Arrow />} data-testid="open-album-preview" onClick={onOpen}>
          翻开相册预览
        </GlassButton>
      </div>
    </section>
    <GlassCard className="migration-note px-5" tint={0.5} data-testid="ui-sample-card">
      <p><strong>只用合成内容。</strong> 这里不登录、不上传，也不会读取私人相册。</p>
      <p>这一版先验证首页到相册的交互。原站没有切换。</p>
    </GlassCard>
  </div>;
}

function Album({ titleRef }) {
  const [spread, setSpread] = useState(0);
  const count = 2;
  const last = Math.max(0, Math.ceil(samplePhotos.length / count) - 1);
  const view = samplePhotos.slice(spread * count, (spread + 1) * count);
  function turn(direction) {
    setSpread(old => Math.max(0, Math.min(last, old + direction)));
  }
  return <section className="preview-view preview-album" id="preview-album" aria-labelledby="preview-album-title">
    <header>
      <p className="preview-kicker">情侣空间 · 合成相册</p>
      <h1 id="preview-album-title" ref={titleRef} tabIndex={-1}>随时翻看的回忆</h1>
      <p>这是内置的示意相册，不访问你们的照片。原站的纸页弯曲动画尚未迁入。</p>
    </header>
    <div className="preview-cover">
      <Cats />
      <h2>我们的相册</h2>
      <small>合成示意 · {samplePhotos.length} 张</small>
    </div>
    <div>
      <div className="photo-samples">
        {view.map(item => <figure key={item.title}>
          <div aria-hidden="true" style={{ aspectRatio:'4 / 3', borderRadius:3,
            background:'radial-gradient(ellipse at 72% 28%, #fff5bd 0 7%, transparent 7.6%), linear-gradient(153deg, '+item.colors[0]+' 0 59%, '+item.colors[1]+' 59%)',
          }} />
          <figcaption>{item.title} <small>{item.date}</small></figcaption>
        </figure>)}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2" aria-label="合成翻页">
        <GlassButton size="lg" pull={false} disabled={!spread} icon={<Arrow reverse />} iconPosition="start" onClick={() => turn(-1)}>上一页</GlassButton>
        <span role="status" aria-atomic="true" className="tabular-nums">{spread * count + 1}–{Math.min((spread + 1) * count, samplePhotos.length)} / {samplePhotos.length}</span>
        <GlassButton size="lg" pull={false} disabled={spread === last} icon={<Arrow />} onClick={() => turn(1)}>下一页</GlassButton>
      </div>
    </div>
  </section>;
}

function App() {
  const [view, setView] = useState(routeFromHash);
  const titleRef = useRef(null);
  const focusNext = useRef(false);

  useEffect(() => {
    const readRoute = () => {
      focusNext.current = true;
      setView(routeFromHash());
    };
    addEventListener('hashchange', readRoute);
    addEventListener('popstate', readRoute);
    return () => {
      removeEventListener('hashchange', readRoute);
      removeEventListener('popstate', readRoute);
    };
  }, []);

  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    titleRef.current?.focus({preventScroll: true});
    window.scrollTo({top:0,behavior:'instant'});
  }, [view]);

  function go(next) {
    if (view === next) return;
    focusNext.current = true;
    history.pushState(null, '', nav[next].hash);
    setView(next);
  }

  return <div className="migration-shell" data-app-version="react-preview">
    <header className="preview-header">
      <div className="header-inner">
        <div className="people-mark" role="img" aria-label="合成情侣头像">
          <span className="preview-avatar" aria-hidden="true">小</span>
          <Bond />
          <span className="preview-avatar" aria-hidden="true">满</span>
        </div>
        <nav className="preview-nav" aria-label="预览导航">
          {Object.entries(nav).map(([id,item]) =>
            <GlassButton key={id} size="lg" pull={false}
              material={view===id?'tinted':'clear'}
              className={view===id?'bg-[#d4e6dc] text-[#183d42]':'text-[#183d42]'}
              aria-current={view===id?'page':undefined}
              data-testid={'nav-'+id}
              onClick={() => go(id)}>{item.label}
            </GlassButton>)}
        </nav>
        <p className="environment-note">独立本机预览<br />合成预览</p>
      </div>
    </header>
    <main className="preview-main" id="preview-main">
      {view === 'home' ? <Home titleRef={titleRef} onOpen={() => go('album')} /> : <Album titleRef={titleRef} />}
    </main>
    <footer className="preview-footer">前端迁移试运行 · 原站未切换</footer>
  </div>;
}

createRoot(document.getElementById('root')).render(<App />);
