
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {headerGlassInventory} from './src/glass-inventory-header.js';
import {spaceGlassInventory} from './src/glass-inventory-space.js';
import {adminGlassInventory} from './src/glass-inventory-admin.js';

const here=path.dirname(fileURLToPath(import.meta.url));
const read=f=>fs.readFileSync(path.join(here,f),'utf8');
const names={header:'space',space:'space',admin:'admin'};
const types={
  'header-account-summary':'outline','header-peer-action':'outline',
  'header-account-panel':'panel','header-mood-share':'toggle',
  'header-mood-save':'primary','header-profile-link':'button',
  'shared-dialog-shells':'dialog','shared-confirm-shell':'dialog','shared-status-toast':'status',
  'space.home.pair':'primary','space.home.danmaku':'outline','space.home.background-upload':'outline',
  'space.home.danmaku-send':'primary','space.home.danmaku-remove':'danger',
  'space.daily.period':'card','space.daily.diary':'card','space.daily.travel':'card','space.daily.presence':'card',
  'space.album.upload':'primary','space.album.retry':'button','space.album.photo-rename':'button',
  'space.album.photo-delete':'danger','space.timeline.add':'primary','space.timeline.submit':'primary',
  'space.timeline.delete':'danger','space.play.match':'card','space.play.arcade':'card','space.play.talk':'card',
  'admin-navigation':'tab','admin-db-table':'tab','admin-db-schema':'disclosure','admin-db-query':'input',
  'admin-db-field':'input','admin-db-value':'input','admin-db-size':'input','admin-start-time':'input',
  'admin-start-zone':'input','admin-start-save':'primary','admin-start-clear':'danger',
  'admin-front-image-file':'file','admin-front-image-upload':'primary','admin-front-image-remove':'danger',
  'admin-site-fields':'input','admin-site-save':'primary','admin-login-logo-file':'file',
  'admin-login-logo-upload':'primary','admin-login-background-file':'file','admin-login-background-upload':'primary',
  'admin-account-fields':'input','admin-account-secret':'input','admin-account-create':'primary',
  'admin-account-delete':'danger','admin-photo-delete':'danger','admin-event-fields':'input',
  'admin-event-date':'input','admin-event-add':'primary','admin-event-delete':'danger',
  'admin-confirm-dialog':'dialog','admin-confirm-accept':'confirm',
  'admin-wheel-theme':'input','admin-wheel-prompt':'input','admin-wheel-dialog':'dialog',
};
const groups=new Map();
function add(role,page,selector){
  if(typeof selector!=='string'||!selector.trim()||/[{};]/.test(selector))throw Error('Invalid glass selector: '+selector);
  if(!['space','admin'].includes(page))throw Error('Unknown page: '+page);
  if(!groups.has(role))groups.set(role,new Set());
  groups.get(role).add('[data-glass-page='+page+'] :is('+selector+')');
}
const inventories=[...headerGlassInventory,...spaceGlassInventory,...adminGlassInventory];
for(const row of inventories) {
  if(row.mode!=='native-adapter'||row.status!=='planned')continue;
  if(row.key==='header-session-controls'){
    add('button','space','#app #spaceSession > #adminLink');
    add('outline','space','#app #spaceSession > #logout');
  } else if(row.key==='space.shared.confirm') {
    add('button','space','#siteConfirmDialog #siteConfirmCancel');
    add('confirm','space','#siteConfirmDialog #siteConfirmAccept');
  } else if(row.key==='space.album.rename-confirm') {
    add('button','space','#photoRenameDialog #photoRenameCancel');
    add('primary','space','#photoRenameDialog #photoRenameSave');
  } else if(row.key==='shared-dialog-shells') {
    add('dialog','space','#app dialog.space-dialog:not(.space-viewer)');
  } else add(types[row.key]||'button',names[row.page],row.selector);
}
// Existing native controls omitted by the targeted behavioral inventories. No
// templates, options, DOM snapshots, events, data properties or package installs.
const additions={
  space:{
    'login-field':'#login :is(#username,#password)',
    input:'#accountMoodCustom,#profile form :is(input,textarea,select),#heroDanmakuText,#photoRenameInput,#eventEditor :is(input,textarea,select),#dailyBody :is(input:not([type=checkbox],[type=radio],[type=file]),select,textarea),#eventOrder,#photoPeriod',
    checkbox:'#heroDanmakuPermanent,#dailyBody input[type=checkbox]',
    file:'#profileAvatarFile',
    card:'#profileGrid > .profile-block',
    badge:'#events .space-badge,#accountMoodExpiry',
    button:'#profile :is(.profile-heading a.space-button,#profileRetry),#dailyBody button.space-button:not(.danger),#playStage button:is(.space-button,[data-play-choice]),#photoViewer [data-close-dialog],#heroDanmakuDialog #heroDanmakuClose',
    primary:'#profile button:is(#profileSaveAvatar,#profileSaveDisplay,#profileSaveGender,#profileSaveAccount),#dailyBody button[type=submit]',
    danger:'#profileRemoveAvatar,#dailyBody button.danger',
    disclosure:'#dailyBody details > summary',
    outline:'#login #password + button',
  },
  admin:{
    card:'main.layout .card:not(.photo)',
    badge:'#usersTable .badge',
    status:'#toast[role=status]',
  },
};
for(const [page,roles] of Object.entries(additions))for(const [role,selector] of Object.entries(roles))add(role,page,selector);
// :is() lets every proof-target share one compact rule without a repeated
// application loop. All selectors are scoped to one of these two existing pages.
const sel=(...groupsWanted)=>{
  const selectors=groupsWanted.flatMap(role=>[...(groups.get(role)||[])]);
  if(!selectors.length)throw Error('Empty design role: '+groupsWanted.join(','));
  return ':is('+selectors.join(',\\n')+')';
};
const apply=(roles,body,pseudo='')=>sel(...roles.split(' '))+pseudo+' { '+body+' }';
const base=read('src/glass-system.css').trim();
const deviceCss=[
'/* Shared site optics: native controls, fixed local colors, never a live backdrop. */',
':where([data-glass-page],[data-glass-page] dialog,[data-glass-page] .identity-panel) {\\n'+
'  --couple-rim:rgb(255 255 255 / .64);--couple-shade:rgb(42 76 67 / .06);--couple-edge:rgb(49 78 74 / .26);\\n'+
'  --couple-focus:#306365;--couple-sheet:#fffcf4;--couple-tint:rgb(255 253 246 / .44);--couple-raised:#fffdf6;\\n'+
'  --couple-card:linear-gradient(155deg,rgb(255 255 255 / .46),transparent 62%);--couple-ink:#203a40;\\n'+
'  --couple-capsule:linear-gradient(163deg,var(--couple-rim) 0%,transparent 38%,var(--couple-shade) 100%);\\n'+
'  --couple-selected:#dcebe3;--couple-danger:#893b43;--couple-danger-surface:#f9e9e6;\\n'+
'}',
':where([data-glass-page]) :where([data-mood-tone=dark]) {\\n'+
'  --couple-rim:rgb(255 255 255 / .087);--couple-shade:rgb(0 0 0 / .075);--couple-edge:rgb(255 250 244 / .28);\\n'+
'  --couple-focus:#fff2ca;--couple-sheet:#2e3a46;--couple-tint:rgb(255 255 255 / .055);--couple-raised:#303d48;\\n'+
'  --couple-card:linear-gradient(155deg,rgb(255 255 255 / .075),transparent 62%);--couple-ink:#fff8f1;\\n'+
'  --couple-selected:#49566b;--couple-danger:#ffe5e5;--couple-danger-surface:#67464f;\\n'+
'}',
'@media not (forced-colors:active) {',
apply('button','border-color:var(--couple-edge);border-radius:var(--ui-glass-pill,999px);background-color:var(--couple-tint);background-image:var(--couple-capsule);color:var(--couple-ink);'),
apply('tab toggle','border-color:var(--couple-edge);border-radius:var(--ui-glass-pill,999px);background-color:var(--couple-tint);background-image:var(--couple-capsule);'),
apply('tab toggle','background-color:var(--couple-selected);color:var(--couple-ink);',':is([aria-current=page],[aria-pressed=true],[aria-selected=true])'),
apply('primary confirm','border-radius:var(--ui-glass-pill,999px);background-image:linear-gradient(174deg,rgb(255 255 255 / .19),transparent 52%,rgb(0 0 0 / .08));'),
apply('outline','border-color:var(--couple-edge);box-shadow:inset 0 1px 0 color-mix(in srgb,var(--couple-rim) 53%,transparent);'),
apply('button tab toggle outline','border-color:color-mix(in srgb,var(--couple-edge) 88%,var(--couple-ink));',':not(:disabled,[aria-disabled=true]):hover'),
apply('panel card dialog','border-color:var(--couple-edge);background-image:var(--couple-card);'),
'[data-glass-page=admin] #overview .cards [data-admin-official-stat-card].official-admin-stat-card { background-image:none!important; background-color:#fffcf5; }',
'[data-glass-page=space] #play .space-games > button[data-official-play-card] { background-image:none!important; }',
'[data-glass-page=space] #play .space-games > button[data-official-play-card] [data-play-glass-content] { display:contents; font:inherit; color:inherit; }',
'[data-glass-page=space] #play .space-games > button[data-official-play-card]:focus-visible { outline:2px solid var(--couple-focus);outline-offset:3px; }',
'[data-glass-page=space] #play .space-games > button[data-official-play-card] [data-play-glass-content] > svg.site-icon { position:absolute; inset-block-start:15px; inset-inline-end:14px; }',
apply('dialog','background-color:var(--couple-raised);'),
apply('input','border-color:var(--couple-edge);background-color:var(--couple-sheet);background-image:linear-gradient(180deg,var(--couple-shade),transparent 60%);caret-color:currentColor;'),
apply('login-field','box-shadow:inset 0 1px 0 rgb(255 255 255 / .2);'),
apply('checkbox','accent-color:#347261;'),
apply('file','border-color:var(--couple-edge);border-radius:999px;background-color:var(--couple-tint);background-image:var(--couple-capsule);color:var(--couple-ink);','::file-selector-button'),
apply('disclosure','border-radius:.65rem;'),
apply('disclosure','background-image:var(--couple-card);',':hover'),
apply('badge','border-radius:999px;background-image:var(--couple-capsule);'),
apply('danger','border-color:color-mix(in srgb,var(--couple-danger) 35%,transparent);border-radius:999px;background-color:var(--couple-danger-surface);color:var(--couple-danger);'),
apply('status','border-radius:.8rem;box-shadow:inset 0 1px 0 rgb(255 255 255 / .24),0 10px 28px rgb(24 40 40 / .18);'),
apply('button tab toggle primary confirm input checkbox disclosure danger','outline:2px solid var(--couple-focus);outline-offset:2px;',':focus-visible'),
'}',
].join('\\n').replaceAll('\\n','\n');

export function describeGlassSystem() {
  const modes=Object.fromEntries(['official','lens','native-adapter','not-applicable'].map(mode=>[mode,0]));
  const byPage={header:0,space:0,admin:0};
  for(const row of inventories){modes[row.mode]++;if(row.mode==='native-adapter')byPage[row.page]++;}
  return {modes,byPage,generatedRoles:Object.fromEntries([...groups].map(([key,list])=>[key,list.size])),
    note:'Native adapter means CSS and the existing native node; it does not mean full official React component.'};
}

function sharedGlassSource() {
  if(!base.includes('--ui-glass-pill')||!base.includes('forced-colors'))throw Error('Shared opt-in tokens are unavailable');
  const boundary=':where([data-glass-component]) { color:var(--ui-glass-ink) }';
  const tokens=base.split(boundary);
  if(tokens.length!==2)throw Error('Missing token boundary');
  const palette=tokens[0].trim().replaceAll('[data-glass-system],[data-glass-component]','[data-glass-page]');
  const marker='/* Approved shared native control variants. */';
  const variants=base.split(marker);
  if(variants.length!==2)throw Error('Missing approved variant boundary');
  return {palette,variants:marker+variants[1]};
}
export function makeGlassSystem() {
  const {palette,variants}=sharedGlassSource();
  return palette+'\n\n'+deviceCss+'\n\n'+variants+'\n';
}
// /register keeps its inline-only style CSP. Emit the same design tokens and
// opt-in controls, but not the legacy page-role inventory or layout rules.
export function makeRegistrationGlass() {
  const {palette,variants}=sharedGlassSource();
  const marker='\n@media not (forced-colors:active) {';
  const split=deviceCss.indexOf(marker);
  if(split<0)throw Error('Missing shared optics token boundary');
  return palette+'\n\n'+deviceCss.slice(0,split)+'\n\n'+variants+'\n';
}
export function applyGlassSiteMarkup(source,page) {
  if(!['space','admin'].includes(page))throw Error('Unknown glass page');
  const previous='<body>';
  const after='<body data-glass-page="'+page+'">';
  if(source.includes(after))return source;
  if(source.split(previous).length!==2)throw Error('Expected one native body');
  return source.replace(previous,after);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  if(process.argv.includes('--report'))console.log(JSON.stringify(describeGlassSystem(),null,2));
  else if(process.argv.includes('--stdout'))process.stdout.write(makeGlassSystem());
  else if(process.argv.includes('--register-inline'))process.stdout.write(makeRegistrationGlass());
  else throw Error('Use --stdout, --register-inline, --report or import makeGlassSystem()');
}
