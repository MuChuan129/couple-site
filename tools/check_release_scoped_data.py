"""Synthetic, offline release-transfer acceptance. Run: python -B tools/check_release_scoped_data.py"""
import base64, contextlib, hashlib, json, os, shutil, sqlite3, subprocess, sys, tempfile, zipfile
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
TOOL=ROOT/"tools"/"release_scoped_data.py"
MODULES="database account-ids together presence-activity hero-messages match-three-leaderboard match-three diary travel-checklist couple-wheel".split()
PIC=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")
HERO="hero-11111111-1111-1111-1111-111111111111.png"
AVATAR="avatar-22222222-2222-2222-2222-222222222222.png"


def init(root):
    root.mkdir()
    for name in MODULES: shutil.copyfile(ROOT/(name+".js"),root/(name+".js"))
    subprocess.run(["node","-e","require('./database.js');process.exit(0)"],cwd=root,check=True,capture_output=True)
    return root/"data"


@contextlib.contextmanager
def db(data):
    with contextlib.closing(sqlite3.connect(data/"site.db")) as conn:
        with conn:yield conn


def run(action, d, file, error=None, confirmed=True):
    args=[sys.executable, "-B", str(TOOL),action,"--data",str(d),"--bundle",str(file)]
    if action=="apply" and confirmed: args.append("--offline-copy")
    r=subprocess.run(args, capture_output=True,text=True)
    if error:
        assert r.returncode==2 and error in r.stderr,(r.returncode,r.stderr)
        return
    assert r.returncode==0, r.stderr
    return json.loads(r.stdout)


def user(c,id,name,salt="synthetic-cloud-salt",avatar=None):
    c.execute("INSERT INTO users (id,username,display_name,role,active,salt,password_hash,avatar_file,gender) VALUES(?,?,?,'user',1,?,?,?,?)",
              (id,name,name,salt,"synthetic-verifier-"+name,avatar,"female" if name=="sqq" else "male"))


def main():
    with tempfile.TemporaryDirectory() as tmp:
        p=Path(tmp).resolve();src=init(p/"source");dst=init(p/"target")
        b=p/"bundle"; (src/"media"/HERO).write_bytes(PIC);(src/"media"/AVATAR).write_bytes(PIC)
        (src/"media"/"p.png").write_bytes(PIC);(src/"media"/"login-background.png").write_bytes(PIC)
        with db(src) as c:
            user(c,"a","lyz","synthetic-source",AVATAR);user(c,"b","sqq","synthetic-source");user(c,"x","outside-account")
            c.executemany("INSERT INTO public_account_ids(code,owner) VALUES(?,?)",[(521,"a"),(520,"b")])
            c.execute("INSERT INTO pairs VALUES('p1','a','b')")
            c.execute("INSERT INTO photos VALUES('p','photo','image/png','2026-01-01',1)")
            c.execute("INSERT INTO anniversaries VALUES('ann','date','2024-01-01','note',0)")
            c.execute("UPDATE site_settings SET hero_image=?, background_ext='.png',background_type='image/png' WHERE id=1",(HERO,))
            c.execute("CREATE TABLE dummy_private(note TEXT)");c.execute("INSERT INTO dummy_private VALUES('omit-this-sentinel')")
        run("export",src,b)
        with zipfile.ZipFile(b) as z:
            assert set(z.namelist())=={"metadata.json","media/p.png","media/"+AVATAR,"media/"+HERO}
            meta=z.read("metadata.json")
            assert all(x not in meta for x in [b"outside-account",b"omit-this-sentinel",b"background_ext"])
        with db(dst) as c:
            user(c,"a","lyz")
            c.execute("INSERT INTO public_account_ids(code,owner) VALUES(521,'a')")
        assert run("plan",dst,b)["new_records"]["users"]==1
        assert not any((dst/"media").iterdir())
        run("apply",dst,b,"offline-copy-confirmation-required",False)
        with db(dst) as c:user(c,"third","unapproved")
        run("plan",dst,b,"unexpected-active-cloud-user")
        with db(dst) as c:c.execute("UPDATE users SET active=0 WHERE id='third'")
        # A same-ID/different-data row must block BEFORE any media or row writes.
        with db(dst) as c:c.execute("INSERT INTO anniversaries VALUES('ann','cloud-custom','2020-01-01','',0)")
        run("apply",dst,b,"conflicting-anniversaries")
        assert not any((dst/"media").iterdir())
        with db(dst) as c:c.execute("DELETE FROM anniversaries WHERE id='ann'")
        (dst/"media"/HERO).write_bytes(b"different")
        run("apply",dst,b,"conflicting-target-media")
        assert (dst/"media"/HERO).read_bytes()==b"different"
        (dst/"media"/HERO).unlink()
        with db(dst) as c:c.execute("CREATE TRIGGER fail_photo BEFORE INSERT ON photos BEGIN SELECT RAISE(ABORT,'SYNTHETIC FAILURE'); END")
        run("apply",dst,b,"IntegrityError")
        assert not any((dst/"media").iterdir())
        with db(dst) as c:
            assert not c.execute("SELECT 1 FROM users WHERE id='b'").fetchone()
            c.execute("DROP TRIGGER fail_photo")
        info=run("apply",dst,b)
        assert info["pair_needs_review"] and info["new_media"]==3
        assert all(x==0 for x in run("apply",dst,b)["new_records"].values())
        with db(dst) as c:
            assert c.execute("SELECT salt,avatar_file FROM users WHERE id='a'").fetchone()==("synthetic-cloud-salt",AVATAR)
            assert c.execute("SELECT active FROM users WHERE id='third'").fetchone()==(0,)
            assert c.execute("SELECT count(*) FROM pairs").fetchone()[0]==0
            assert c.execute("SELECT background_ext,hero_image FROM site_settings").fetchone()==(None,HERO)
            assert not c.execute("SELECT name FROM sqlite_schema WHERE name='dummy_private'").fetchone()
        code="""const s=require('./database.js'); const assert=require('node:assert/strict');
assert.equal(s.getSettings().heroImageUrl,'/api/hero-image');assert.equal(s.getUserAvatar('a'),process.argv[1]);
assert.equal(s.findUserByUsername('lyz').publicId,521);assert.equal(s.findUserByUsername('sqq').publicId,520);
assert.equal(s.getPhoto('p').name,'photo');process.exit(0)"""
        subprocess.run(["node","-e",code,AVATAR],cwd=dst.parent,capture_output=True,check=True)
        print("PASS: isolated real schemas; CLI export, preview, offline guarded apply, media, cloud credentials, collision rollback, account audience, pair warning, idempotence, application reads.")
if __name__=="__main__":main()
