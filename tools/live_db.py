"""Local read-only SQLite viewer. The GUI is the only destination for row values."""
from datetime import datetime
from pathlib import Path
import sqlite3
import sys
import tkinter as tk
from tkinter import ttk

SITE_DB = Path(__file__).resolve().parents[1] / "data" / "site.db"
TITLES = {
    "users": "用户账号", "site_settings": "站点设置", "photos": "照片",
    "anniversaries": "纪念日", "pairs": "两人配对", "pair_requests": "配对邀请",
    "pair_consent": "分享设置", "period_log": "经期记录", "places": "旅行足迹",
    "signs": "星座", "visits": "在线记录", "app_migrations": "数据迁移",
}
PAGE_SIZE = 50
PAPER, WHITE, SEA, INK, MUTED = "#f6f7f3", "#ffffff", "#205961", "#183e47", "#52696b"
LINE, TINT, AMBER = "#dce4df", "#dcece6", "#91432c"
FONT = "Microsoft YaHei UI" if sys.platform == "win32" else "TkDefaultFont"


def ident(name):
    # Only identifiers discovered via SQLite metadata enter the query text.
    return '"' + name.replace('"', '""') + '"'


def display(value):
    if value is None:
        return "NULL"
    if isinstance(value, bytes):
        return "X'" + value.hex() + "'"
    return str(value)


class Database:
    def __init__(self, path):
        self.path = path
        self.conn = None
        self.identity = None
        self.version = None
        self.counts = {}

    def close(self):
        if self.conn is not None:
            self.conn.close()
            self.conn = None
        self.version = None

    def changed(self):
        stat = self.path.stat()
        identity = (stat.st_dev, stat.st_ino)
        if self.conn is None or identity != self.identity:
            self.close()
            self.conn = sqlite3.connect(self.path.as_uri() + "?mode=ro", uri=True,
                                        timeout=0.15, isolation_level=None)
            self.conn.execute("PRAGMA query_only=ON")
            self.conn.execute("PRAGMA trusted_schema=OFF")
            self.identity = identity
        return self.conn.execute("PRAGMA data_version").fetchone()[0] != self.version

    def read(self, table, query="", page=0, sort=None, descending=False, schema=False):
        # Keep counts and the visible page on one committed snapshot, then release it.
        db = self.conn
        db.execute("BEGIN")
        try:
            version = db.execute("PRAGMA data_version").fetchone()[0]
            names = [r[0] for r in db.execute(
                "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name")]
            names = [t for t in TITLES if t in names] + [t for t in names if t not in TITLES]
            self.counts = {t: db.execute(f"SELECT count(*) FROM {ident(t)}").fetchone()[0] for t in names}
            if table not in names:
                table = next(iter(names), None)
                page, sort, query = 0, None, ""
            if not table:
                self.version = version
                return None, [], [], 0, 0
            meta = db.execute('SELECT name,type,pk,"notnull",dflt_value FROM pragma_table_info(?)', (table,)).fetchall()
            if schema:
                cols = ["字段", "类型", "主键顺序", "非空", "默认值"]
                rows = [(name, kind, pk or "—", "是" if required else "否", default)
                        for name, kind, pk, required, default in meta]
                total, page = len(rows), 0
            else:
                cols = [c[0] for c in meta]
                source = " FROM " + ident(table)
                args = []
                total = self.counts[table]
                if query:
                    clauses = [f"instr(lower(CAST({ident(c)} AS TEXT)),lower(?))>0" for c in cols]
                    source += " WHERE " + " OR ".join(clauses)
                    args = [query] * len(cols)
                    total = db.execute("SELECT count(*)" + source, args).fetchone()[0]
                page = max(0, min(page, (total-1)//PAGE_SIZE))
                pk = [ident(c[0]) for c in sorted(meta, key=lambda c: c[2]) if c[2]]
                order = pk or [ident(cols[0])]
                if sort in cols:
                    order.insert(0, ident(sort) + (" DESC" if descending else " ASC"))
                sql = "SELECT " + ",".join(map(ident, cols)) + source + " ORDER BY " + ",".join(order)
                rows = db.execute(sql + " LIMIT ? OFFSET ?", [*args, PAGE_SIZE, page*PAGE_SIZE]).fetchall()
            self.version = version
            return table, cols, rows, total, page
        finally:
            db.execute("ROLLBACK")


class Viewer:
    def __init__(self, root, path=SITE_DB):
        self.root, self.db = root, Database(path)
        self.table, self.page, self.schema = "users", 0, False
        self.query, self.sort, self.desc = "", None, False
        self.live, self.pending, self.timer = True, None, None
        self.cols, self.rows, self.names = [], [], []
        self.last_view = self.last_counts = None
        root.title("小小的我们  ·  实时数据库  /  site.db")
        root.configure(bg=PAPER)
        scale = root.winfo_fpixels("1i") / 96
        self.px = lambda n: round(n*scale)
        px = self.px
        sw, sh = root.winfo_screenwidth(), root.winfo_screenheight()
        width = min(sw-36, max(px(800), min(px(1160), int(sw*.55))))
        height = min(sh-110, px(790))
        root.geometry(f"{width}x{height}+{sw-width-18}+{max(8,(sh-height-46)//2)}")
        root.minsize(min(width,px(688)), min(height,px(480)))
        root.option_add("*Font", (FONT, 10))
        self.styles()

        bar = tk.Frame(root, bg=INK, padx=px(16), pady=px(13))
        bar.pack(fill="x")
        self.label(bar, "本地数据库", WHITE, 13, True).pack(side="left")
        self.label(bar, "  /  site.db    只读", "#bdd9d5", 9).pack(side="left")
        self.button(bar,"刷新",self.refresh,SEA,WHITE).pack(side="right")
        self.toggle = self.button(bar, "暂停", self.pause, INK, WHITE)
        self.toggle.pack(side="right",padx=6)
        self.status = self.label(bar, "", "#b9eee0", 9)
        self.status.pack(side="right", padx=4)

        side = tk.Frame(root,bg=WHITE,padx=px(10),pady=px(12),width=px(182))
        side.pack(side="left",fill="y")
        side.pack_propagate(False)
        self.summary = self.label(side,"数据表", MUTED,9,True)
        self.summary.pack(anchor="w",padx=6,pady=(0,10))
        self.nav = ttk.Treeview(side, columns=("label","count"), show="", selectmode="browse", style="Nav.Treeview")
        self.nav.column("label",width=px(109),minwidth=48)
        self.nav.column("count",width=px(47),minwidth=34,anchor="e")
        self.nav.pack(fill="both",expand=True)
        self.nav.bind("<<TreeviewSelect>>",self.choose)

        main = tk.Frame(root,bg=PAPER,padx=px(14),pady=px(12))
        main.pack(fill="both",expand=True)
        heading = tk.Frame(main,bg=PAPER)
        heading.pack(fill="x")
        self.mode = self.button(heading,"字段结构",self.switch_mode)
        self.mode.pack(side="right")
        self.title = self.label(heading,"",INK,13,True)
        self.title.pack(side="left")
        self.subtitle = self.label(heading,"",MUTED,9)
        self.subtitle.pack(side="left",padx=8)

        search = tk.Frame(main,bg=PAPER)
        search.pack(fill="x",pady=px(12))
        self.label(search,"全表搜索",MUTED,9).pack(side="left",padx=(0,8))
        self.button(search,"清空",self.clear).pack(side="right",padx=(8,0))
        self.text = tk.StringVar()
        self.entry = tk.Entry(search,textvariable=self.text,bd=0,highlightthickness=1,
                              highlightbackground=LINE,highlightcolor=SEA,fg=INK,bg=WHITE,insertbackground=INK)
        self.entry.pack(side="left",fill="x",expand=True,ipady=px(6))
        self.text.trace_add("write",self.debounce)

        foot = tk.Frame(main,bg=PAPER)
        foot.pack(side="bottom",fill="x",pady=(px(10),0))
        self.next = self.button(foot,"下一页",lambda:self.move(1))
        self.next.pack(side="right")
        self.prev = self.button(foot,"上一页",lambda:self.move(-1))
        self.prev.pack(side="right",padx=6)
        self.info = self.label(foot,"",MUTED,9)
        self.info.pack(side="left")
        self.detail = tk.Frame(main,bg=WHITE,padx=px(10),pady=px(8))
        self.detail.pack(side="bottom",fill="x",pady=(px(10),0))
        self.cell_title = self.label(self.detail,"单元格详情",SEA,9,True)
        self.cell_title.pack(anchor="w")
        self.value = tk.Text(self.detail,height=3,wrap="char",relief="flat",bd=0,
                             bg=WHITE,fg=INK,selectbackground=SEA,selectforeground=WHITE)
        self.value.pack(fill="x",pady=(5,0))
        self.set_cell(None)
        content = tk.Frame(main,bg=WHITE)
        content.pack(fill="both",expand=True)
        content.columnconfigure(0,weight=1)
        content.rowconfigure(0,weight=1)
        self.grid = ttk.Treeview(content,show="headings",selectmode="browse")
        self.grid.grid(row=0,column=0,sticky="nsew")
        xbar = ttk.Scrollbar(content,orient="horizontal",command=self.grid.xview)
        ybar = ttk.Scrollbar(content,orient="vertical",command=self.grid.yview)
        xbar.grid(row=1,column=0,sticky="ew")
        ybar.grid(row=0,column=1,sticky="ns")
        self.grid.configure(xscrollcommand=xbar.set,yscrollcommand=ybar.set)
        self.grid.tag_configure("stripe",background="#f3f7f5")
        self.grid.tag_configure("change",background="#faecd2")
        self.empty = self.label(content,"", MUTED,10)
        self.grid.bind("<ButtonRelease-1>",self.inspect)
        self.grid.bind("<KeyRelease>",self.inspect_key)
        root.bind("<F5>",lambda e:self.refresh())
        root.bind("<Control-f>",lambda e:self.entry.focus_set())
        root.bind("<Escape>",lambda e:self.clear())
        root.protocol("WM_DELETE_WINDOW",self.close)
        self.tick()

    @staticmethod
    def label(parent,text,fg=INK,size=10,bold=False):
        return tk.Label(parent,text=text,fg=fg,bg=parent["bg"],bd=0,
                        font=(FONT,size,"bold" if bold else "normal"))

    def button(self,parent,text,command,bg=TINT,fg=INK):
        b = tk.Button(parent,text=text,command=command,fg=fg,bg=bg,bd=0,relief="flat",
                      activebackground=SEA,activeforeground=WHITE,padx=self.px(11),pady=self.px(5),
                      font=(FONT,9),cursor="hand2",highlightthickness=0)
        b.bind("<Enter>",lambda e:b.configure(bg=SEA if fg==WHITE else "#c3ded7"))
        b.bind("<Leave>",lambda e:b.configure(bg=bg))
        return b

    def styles(self):
        style = ttk.Style(self.root)
        style.theme_use("clam")
        style.configure("Treeview",background=WHITE,foreground=INK,fieldbackground=WHITE,
                        font=(FONT,10),rowheight=self.px(35),borderwidth=0)
        style.configure("Treeview.Heading",background="#e6eeeb",foreground=INK,
                        font=(FONT,9,"bold"),padding=(8,self.px(8)),relief="flat")
        style.map("Treeview.Heading",background=[("active",TINT)])
        style.map("Treeview",background=[("selected",TINT)],foreground=[("selected",INK)])
        style.configure("Nav.Treeview",rowheight=self.px(38))
        style.map("Nav.Treeview",background=[("selected",SEA)],foreground=[("selected",WHITE)])

    def choose(self,_event):
        selected = self.nav.selection()
        if not selected or selected[0] == self.table:
            return
        self.table = selected[0]
        self.page, self.sort, self.desc = 0, None, False
        self.clear()

    def clear(self):
        self.text.set("")
        self.search()

    def debounce(self,*_):
        if self.pending:
            self.root.after_cancel(self.pending)
        self.pending = self.root.after(260,self.search)

    def search(self):
        if self.pending:
            self.root.after_cancel(self.pending)
            self.pending = None
        self.query, self.page = self.text.get(), 0
        self.refresh()

    def move(self,step):
        self.page += step
        self.refresh()

    def order(self,col):
        if self.schema:
            return
        self.desc = not self.desc if self.sort == col else False
        self.sort, self.page = col, 0
        self.refresh()

    def switch_mode(self):
        self.schema = not self.schema
        self.mode.configure(text="查看记录" if self.schema else "字段结构")
        self.entry.configure(state="disabled" if self.schema else "normal")
        self.page = 0
        self.refresh()

    def set_cell(self,index,col=0):
        self.cell = None
        text, title = "选择表格中的单元格查看完整内容。", "单元格详情"
        if index is not None and 0 <= index < len(self.rows) and 0 <= col < len(self.cols):
            self.cell = (index,col)
            title = self.cols[col] + "    ·    第 " + str(self.page*PAGE_SIZE+index+1) + " 行"
            text = display(self.rows[index][col])
        self.cell_title.configure(text=title)
        self.value.configure(state="normal")
        self.value.delete("1.0","end")
        self.value.insert("1.0",text)
        self.value.configure(state="disabled")

    def inspect(self,event):
        row, col = self.grid.identify_row(event.y), self.grid.identify_column(event.x)
        if row and col and self.grid.identify_region(event.x,event.y)=="cell":
            self.set_cell(int(row),int(col[1:])-1)

    def inspect_key(self,event):
        row = self.grid.focus()
        if row and event.keysym in ("Up","Down","Left","Right","Home","End","Return"):
            col = self.cell[1] if self.cell else 0
            col += {"Left":-1,"Right":1}.get(event.keysym,0)
            self.set_cell(int(row),max(0,min(col,len(self.cols)-1)))

    def pause(self):
        self.live = not self.live
        self.toggle.configure(text="暂停" if self.live else "恢复")
        if self.live:
            self.refresh()
        else:
            self.status.configure(text="已暂停自动刷新",fg="#ffdfac")

    def tick(self):
        if self.live:
            self.refresh(force=False)
        self.timer = self.root.after(1000,self.tick)

    def refresh(self,force=True):
        try:
            changed = self.db.changed()
            if changed or force:
                table,cols,rows,total,page = self.db.read(
                    self.table,self.query,self.page,self.sort,self.desc,self.schema)
                self.table, self.page = table,page
                self.render_navigation()
                self.render_rows(cols,rows,total)
            status = "●  实时" if self.live else "已暂停"
            self.status.configure(text=status+"   "+datetime.now().strftime("%H:%M:%S"),fg="#b9eee0")
        except (OSError,sqlite3.Error):
            self.db.close()
            self.status.configure(text="等待重新连接",fg="#ffdfac")
            self.info.configure(text="等待 site.db · 每秒重试" if self.live else "连接已暂停")
            if self.last_view is not None:
                self.info.configure(text="连接中断 · 显示上次结果")

    def render_navigation(self):
        counts = self.db.counts
        if counts == self.last_counts:
            return
        self.summary.configure(text=f"{len(counts)} 张表   /   {sum(counts.values())} 条记录")
        if list(counts) != self.names:
            self.nav.delete(*self.nav.get_children())
            self.names = list(counts)
            for name in counts:
                self.nav.insert("","end",iid=name,values=(TITLES.get(name,name),counts[name]))
            if self.table:
                self.nav.selection_set(self.table)
                self.nav.focus(self.table)
        else:
            for name,n in counts.items():
                if n != self.last_counts.get(name):
                    self.nav.set(name,"count",str(n))
        self.last_counts = counts

    def render_rows(self,cols,rows,total):
        key = (self.table,self.schema,self.query,self.sort,self.desc,self.page,tuple(cols))
        same_view = key == self.last_view
        self.info.configure(text=(f"{total} 个字段" if self.schema else
                            f"{total} 条记录   /   第 {self.page+1} 页，共 {max(1,(total+PAGE_SIZE-1)//PAGE_SIZE)} 页"))
        self.prev.configure(state="normal" if self.page>0 else "disabled")
        self.next.configure(state="normal" if not self.schema and (self.page+1)*PAGE_SIZE<total else "disabled")
        if same_view and rows==self.rows:
            return
        if not same_view:
            self.grid.delete(*self.grid.get_children())
            self.grid.configure(columns=cols)
            self.title.configure(text=TITLES.get(self.table,self.table or "暂无数据表"))
            self.subtitle.configure(text=self.table if self.table in TITLES else "")
            for i,c in enumerate(cols):
                arrow = ("  ▼" if self.desc else "  ▲") if not self.schema and c == self.sort else ""
                self.grid.heading(c,text=c+arrow,anchor="w",command=lambda column=c:self.order(column))
                compact = c in ("active","sort_order","role","sign","periods","presence","类型","非空")
                width = max(len(c)*9+36,92 if compact else 145)
                self.grid.column(c,width=self.px(width),minwidth=self.px(72),stretch=False)
            self.grid.xview_moveto(0)
            self.grid.yview_moveto(0)
            self.set_cell(None)
        for i,row in enumerate(rows):
            item = str(i)
            if same_view and i<len(self.rows) and row==self.rows[i]:
                continue
            values = [display(v).replace("\n","  ") for v in row]
            tags = ("change",) if same_view else (("stripe",) if i%2 else ())
            if self.grid.exists(item):
                self.grid.item(item,values=values,tags=tags)
            else:
                self.grid.insert("","end",iid=item,values=values,tags=tags)
        for item in self.grid.get_children()[len(rows):]:
            self.grid.delete(item)
        if same_view:
            self.root.after(1250,self.clear_highlights)
        self.rows, self.cols, self.last_view = rows,cols,key
        if self.cell:
            self.set_cell(*self.cell)
        if rows:
            self.empty.place_forget()
        else:
            self.empty.configure(text="没有匹配的记录" if self.query else "这张表还没有记录")
            self.empty.place(relx=.5,rely=.5,anchor="center")

    def clear_highlights(self):
        for item in self.grid.tag_has("change"):
            self.grid.item(item,tags=("stripe",) if int(item)%2 else ())

    def close(self):
        for timer in (self.timer,self.pending):
            if timer:
                self.root.after_cancel(timer)
        self.db.close()
        self.root.destroy()


def main():
    if sys.platform=="win32":
        import ctypes
        ctypes.windll.user32.SetProcessDPIAware()
    root = tk.Tk()
    Viewer(root)
    root.mainloop()


if __name__ == "__main__":
    main()
