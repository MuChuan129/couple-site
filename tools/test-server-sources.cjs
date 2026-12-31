'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const project = path.resolve(__dirname, '..');
const serverSources = ['server.js', 'space-content.js', 'couple-routes.js', 'game-routes.js', 'space-membership.js', 'diary-calendar.js', 'web-registration-fields.js', 'personal-space.js', 'miniprogram-web-login.js', 'login-math.js', 'database.js', 'together.js', 'hero-messages.js', 'login-altcha.js', 'match-three.js', 'match-three-leaderboard.js', 'diary.js', 'account-ids.js', 'presence-activity.js', 'arcade-online.js', 'travel-checklist.js', 'couple-wheel.js', 'anniversary-fields.js', 'profile-fields.js', 'miniprogram-auth.js', 'miniprogram-qr-binding.js', 'miniprogram-qr-provider.js', 'miniprogram-qr-encoder-vendor.js', 'miniprogram-qr-encoder-LICENSE.txt', 'miniprogram-media.js', 'miniprogram-link.js'];
const copyExclusive = (from, to) => fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);

// The integration suites run the real handler from their own new temporary
// fixture. Copy only production source/dependency bytes, never data or secrets.
function copyTestServerSources(target,household) {
  const parent = fs.realpathSync(os.tmpdir());
  const root = fs.realpathSync(target);
  const relative = path.relative(parent, root);
  if (!/^couple-[\w-]+$/.test(relative)) throw new Error('Expected a couple-site test directory under temporary storage');
  const modules = path.join(root, 'node_modules');
  if (fs.existsSync(modules) || serverSources.some(name => fs.existsSync(path.join(root, name)))) {
    throw new Error('Refusing to overwrite a server test fixture');
  }

  if(household){
    const data=path.join(root,'data');
    fs.mkdirSync(data,{recursive:true});
    const db=new (require('node:sqlite').DatabaseSync)(path.join(data,'site.db'));
    try{
      db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT UNIQUE,display_name TEXT,role TEXT,active INTEGER,salt TEXT,password_hash TEXT,gender TEXT);
        CREATE TABLE pairs(id TEXT PRIMARY KEY,a TEXT,b TEXT);`);
      for(const [i,id] of household.entries()){
        db.prepare("INSERT INTO users VALUES(?,?,?,?,1,'synthetic','unused',?)")
          .run(id,i?'lyz':'sqq',id,/admin|manager/.test(id)?'admin':'user',i?'male':'female');
      }
      db.prepare("INSERT INTO pairs VALUES('fixture-pair',?,?)").run(...household);
    }finally{db.close();}
  }
  const entry = require.resolve('altcha-lib');
  const installed = path.resolve(path.dirname(entry), '../../..');
  const dependency = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8'));
  if (dependency.name !== 'altcha-lib' || dependency.version !== '2.10.0' ||
      entry !== path.join(installed, 'dist', 'cjs', 'v2', 'index.js')) {
    throw new Error('Expected ALTCHA CommonJS bytes from the pinned installation');
  }

  for (const name of serverSources) copyExclusive(path.join(project, name), path.join(root, name));
  const destination = path.join(modules, 'altcha-lib');
  const runtime = path.join('dist', 'cjs');
  fs.mkdirSync(path.join(destination, runtime), { recursive:true });
  for (const name of ['package.json', 'LICENSE.txt', path.join(runtime, 'package.json')]) {
    copyExclusive(path.join(installed, name), path.join(destination, name));
  }
  fs.cpSync(path.join(installed, runtime, 'v2'), path.join(destination, runtime, 'v2'), {
    recursive:true, force:false, errorOnExist:true
  });
}

module.exports = copyTestServerSources;

module.exports.headers=async(origin,key)=>{
  if(!key)return {};
  const url=new URL(origin);
  if(url.hostname!=='127.0.0.1'||!url.port||url.port==='3010'||url.port==='3012')throw Error('Expected isolated local fixture');
  const res=await fetch(url.origin+'/api/me',{redirect:'error',headers:{cookie:'couple_session='+key}});
  if(!res.ok)return {};
  const me=await res.json();
  return {'x-couple-personal-page':me.pageContext,...(me.pairAccess.paired?{'x-pair-id':me.pairAccess.pairId}:{})};
};

module.exports.pair=async(req,a,b)=>{
  const route='/api/personal-space/pairing';
  const post=async(who,action,other)=>{
    const {json}=await req(other,'/api/me');
    return req(who,route,{action,publicId:json.publicId,pairId:null});
  };
  const invite=await post(a,'invite',b);
  return invite.status===200?post(b,'accept',a):invite;
};
