"""Whitelist-only couple-site release transfer. Use a verified private directory and an offline DB copy.
Export on source; transfer the private bundle directly by encrypted transport; use plan then apply
on a service-user-owned, offline copy of the target data directory. Do not write to a running site.
The JSON payload includes password verifiers, not plaintext passwords: never commit or print it.
"""
import argparse, contextlib, hashlib, json, os, re, sqlite3, stat, sys, zipfile
from pathlib import Path

VERSION = 1
ACCOUNTS = {"lyz", "sqq"}
COLUMNS = {
    "users": "id username display_name role active salt password_hash gender avatar_file",
    "public_account_ids": "code owner retired",
    "photos": "id name mime created_at sort_order",
    "anniversaries": "id title date note sort_order",
}
TABLES = tuple(COLUMNS)
EXT = {"image/jpeg": ".jpg", "image/png": ".png", "image/gif": ".gif", "image/webp": ".webp"}
UUID = r"[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}"
LIMIT = 32 * 1024**2


class Blocked(Exception):
    pass


def require(ok, code):
    if not ok:
        raise Blocked(code)


def disk_file(path):
    return path.is_file() and not path.is_symlink() and path.resolve() == path.absolute()


def data_dir(raw):
    p = Path(raw).absolute()
    require(p == p.resolve() and p.is_dir() and disk_file(p / "site.db"), "invalid-data-root")
    m = p / "media"
    require(m.is_dir() and m.resolve() == m, "invalid-media-root")
    return p


def connect(data, write=False):
    db = sqlite3.connect((data / "site.db").as_uri() + ("?mode=rw" if write else "?mode=ro"), uri=True, isolation_level=None)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA trusted_schema=OFF")
    db.execute("PRAGMA busy_timeout=5000")
    return db


def read(db, t, clause="", params=(), omit=()):
    fields = [k for k in COLUMNS[t].split() if k not in omit]
    return [dict(r) for r in db.execute("SELECT " + ",".join(fields) + " FROM " + t + " " + clause, params)]


def refs(meta):
    require(meta.get("v") == VERSION and set(meta) == {"v", "hero", "paired", *TABLES}, "unknown-format")
    for t in TABLES:
        require(isinstance(meta[t], list) and all(type(r) is dict and set(r) == set(COLUMNS[t].split()) for r in meta[t]), "invalid-fields")
    require(type(meta["paired"]) is bool, "invalid-pair-state")
    u = meta["users"]
    require(len(u) == 2 and {r["username"].lower() for r in u} == ACCOUNTS and len({r["id"] for r in u}) == 2, "expected-two-named-users")
    require(all(r["active"] == 1 and r["role"] in ("admin","user") and r["password_hash"] and r["salt"] for r in u), "account-unusable")
    codes = meta["public_account_ids"]
    require(len(codes) == 2 and {r["owner"] for r in codes} == {r["id"] for r in u} and all(r["retired"] == 0 for r in codes), "missing-active-account-ids")
    files = set()
    for r in meta["photos"]:
        require(re.fullmatch(r"[A-Za-z0-9_-]{1,150}", r["id"]) and not r["id"].lower().startswith(("hero-", "avatar-", "site-logo", "login-background")) and r["mime"] in EXT, "invalid-album-reference")
        files.add(r["id"] + EXT[r["mime"]])
    for r in u:
        if r["avatar_file"]:
            require(re.fullmatch("avatar-"+UUID+r"\.(jpg|png|gif|webp)", r["avatar_file"]), "invalid-avatar-reference")
            files.add(r["avatar_file"])
    require(isinstance(meta["hero"], str) and re.fullmatch("hero-"+UUID+r"\.(jpg|png|gif|webp)", meta["hero"]), "missing-or-invalid-homepage-background")
    files.add(meta["hero"])
    return files


def source(db):
    meta = {"v": VERSION, "hero": db.execute("SELECT hero_image FROM site_settings WHERE id=1").fetchone()[0]}
    meta["users"] = read(db, "users", "WHERE username COLLATE NOCASE IN (?,?)", ("lyz","sqq"))
    meta["public_account_ids"] = read(db,"public_account_ids","WHERE retired=0 AND owner IN (SELECT id FROM users WHERE username COLLATE NOCASE IN (?,?))", ("lyz","sqq"))
    ids = [u["id"] for u in meta["users"]]
    meta["paired"] = bool(len(ids)==2 and db.execute("SELECT 1 FROM pairs WHERE (a=? AND b=?) OR (a=? AND b=?)",(*ids,*reversed(ids))).fetchone())
    for t in ("photos","anniversaries"):
        meta[t] = read(db,t,"ORDER BY sort_order,rowid")
    return meta


def summary(meta):
    return {"accounts": len(meta["users"]), "photos": len(meta["photos"]), "anniversaries": len(meta["anniversaries"]), "homepage_background": True}


def allowed_bundle(raw):
    b = Path(raw).absolute()
    repo = Path(__file__).resolve().parents[1]
    require(b.parent.resolve()==b.parent and b.parent.is_dir() and not b.is_symlink() and repo not in b.parents, "bundle-must-be-outside-checkout")
    if os.name == "posix":
        require(not (b.parent.stat().st_mode & 0o077), "private-bundle-directory-required")
    return b


def make(src, raw_bundle):
    data, b = data_dir(src), allowed_bundle(raw_bundle)
    require(data not in b.parents and b != data, "use-separate-transfer-dir")
    with contextlib.closing(connect(data)) as db:
        db.execute("BEGIN")
        meta=source(db)
        files=refs(meta)
        fd=os.open(b,os.O_EXCL|os.O_CREAT|os.O_WRONLY|getattr(os,"O_BINARY",0),0o600)
        try:
            with os.fdopen(fd,"wb") as out, zipfile.ZipFile(out,"w",compression=zipfile.ZIP_STORED) as z:
                z.writestr("metadata.json", json.dumps(meta,ensure_ascii=False).encode())
                for name in sorted(files):
                    f = data / "media" / name
                    require(disk_file(f) and 0<f.stat().st_size<=LIMIT,"missing-or-invalid-source-media")
                    with f.open("rb") as s: z.writestr("media/"+name,s.read(LIMIT+1))
        except BaseException:
            b.unlink(missing_ok=True)
            raise
    return summary(meta)


def checkrow(db, table, row, where, params):
    # Existing cloud credentials are authoritative: never read or overwrite their values.
    omit = ("salt","password_hash") if table == "users" else ()
    existing = read(db,table,where,params,omit)
    if not existing:
        return True
    want={k:v for k,v in row.items() if k not in omit}
    if table=="users" and len(existing)==1:
        # An empty field on an older installation may be filled, never overwrite a selection.
        for k in ("avatar_file","gender"):
            if existing[0][k] is None or row[k] is None: want[k]=existing[0][k]
    require(len(existing)==1 and existing[0]==want, "conflicting-"+table)
    return False


def apply(dest, raw_bundle, write=False):
    data, b = data_dir(dest), allowed_bundle(raw_bundle)
    require(disk_file(b),"invalid-transfer-package")
    with zipfile.ZipFile(b) as z, contextlib.closing(connect(data,write)) as db:
        infos=z.infolist()
        names={i.filename for i in infos}
        require(len(names)==len(infos) and all(i.compress_type==zipfile.ZIP_STORED and 0<i.file_size<=LIMIT for i in infos) and "metadata.json" in names,"invalid-package-members")
        meta=json.loads(z.read("metadata.json"))
        files=refs(meta)
        require(names=={"metadata.json",*("media/"+n for n in files)},"non-whitelisted-media")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        written=[]
        try:
            # Photos and anniversaries are shared with every active account on this application.
            require(not db.execute("SELECT 1 FROM users WHERE active=1 AND username COLLATE NOCASE NOT IN (?,?) LIMIT 1",("lyz","sqq")).fetchone(),"unexpected-active-cloud-user")
            inserts={t:[] for t in TABLES}
            for t in TABLES:
                for r in meta[t]:
                    if t=="users":
                        where,params="WHERE id=? OR username=? COLLATE NOCASE",(r["id"],r["username"])
                    elif t=="public_account_ids":
                        where,params="WHERE code=? OR owner=?",(r["code"],r["owner"])
                    else:
                        where,params="WHERE id=?",(r["id"],)
                    if checkrow(db,t,r,where,params):
                        inserts[t].append(r)
            row=db.execute("SELECT hero_image FROM site_settings WHERE id=1").fetchone()
            require(row and (not row[0] or row[0]==meta["hero"]),"conflicting-homepage-background")
            ids=[r["id"] for r in meta["users"]]
            target_paired=bool(db.execute("SELECT 1 FROM pairs WHERE (a=? AND b=?) OR (a=? AND b=?)",(*ids,*reversed(ids))).fetchone())
            add=[]
            for name in sorted(files):
                f=data/"media"/name
                blob=z.read("media/"+name)  # also verifies ZIP CRC
                if f.exists() or f.is_symlink():
                    require(disk_file(f) and f.stat().st_size==len(blob) and hashlib.sha256(f.read_bytes()).digest()==hashlib.sha256(blob).digest(),"conflicting-target-media")
                else:
                    add.append(name)
            if write:
                for name in add:
                    p=data/"media"/name
                    fd=os.open(p,os.O_EXCL|os.O_CREAT|os.O_WRONLY|getattr(os,"O_BINARY",0),0o600)
                    written.append(p)
                    with os.fdopen(fd,"wb") as out:
                        out.write(z.read("media/"+name));out.flush();os.fsync(out.fileno())
                for t in TABLES:
                    keys=COLUMNS[t].split()
                    sql="INSERT INTO "+t+" ("+",".join(keys)+") VALUES ("+",".join("?" for _ in keys)+")"
                    db.executemany(sql,([r[k] for k in keys] for r in inserts[t]))
                for user in meta["users"]:
                    for key in ("avatar_file","gender"):
                        if user[key] is not None:
                            db.execute("UPDATE users SET "+key+"=? WHERE id=? AND "+key+" IS NULL",(user[key],user["id"]))
                if not row[0]: db.execute("UPDATE site_settings SET hero_image=? WHERE id=1", (meta["hero"],))
                db.execute("COMMIT")
            else:
                db.execute("ROLLBACK")
            return {**summary(meta),"new_records":{t:len(v) for t,v in inserts.items()},"new_media":len(add),"applied":write,"pair_needs_review":meta["paired"] and not target_paired}
        except BaseException:
            if db.in_transaction: db.execute("ROLLBACK")
            for p in written: p.unlink(missing_ok=True)
            raise


def main():
    a=argparse.ArgumentParser(description=__doc__)
    a.add_argument("action",choices=("export","plan","apply"))
    a.add_argument("--data",required=True,help="Source for export, initialized offline target copy for plan/apply")
    a.add_argument("--bundle",required=True,help="Path under a private transfer directory outside the checkout")
    a.add_argument("--offline-copy",action="store_true",help="Confirm apply target is offline and backed up")
    opt=a.parse_args()
    try:
        if opt.action=="apply":require(opt.offline_copy,"offline-copy-confirmation-required")
        result=make(opt.data,opt.bundle) if opt.action=="export" else apply(opt.data,opt.bundle,opt.action=="apply")
        print(json.dumps(result,ensure_ascii=True))
    except (Blocked,OSError,ValueError,TypeError,KeyError,IndexError,sqlite3.Error,zipfile.BadZipFile) as ex:
        # No names, file paths, verifier values, DB rows or note contents in diagnostics.
        print("blocked: "+(str(ex) if isinstance(ex,Blocked) else type(ex).__name__),file=sys.stderr)
        return 2
    return 0

if __name__=="__main__":sys.exit(main())
