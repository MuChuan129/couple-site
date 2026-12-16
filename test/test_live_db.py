import sqlite3
import tempfile
import tkinter as tk
import unittest
from pathlib import Path

from tools.live_db import Database, Viewer


class ViewerTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "test.db"
        self.writer = sqlite3.connect(self.path, isolation_level=None)
        self.addCleanup(self.writer.close)
        self.writer.executescript("""
            PRAGMA journal_mode=WAL;
            CREATE TABLE users(id INTEGER PRIMARY KEY, label TEXT, note TEXT);
            CREATE TABLE events(id INTEGER PRIMARY KEY, event TEXT);
            INSERT INTO users VALUES(1,'first','example');
        """)

    def test_committed_changes_only_and_read_only(self):
        db = Database(self.path)
        self.addCleanup(db.close)
        self.assertTrue(db.changed())
        self.assertEqual(db.read("users")[3],1)
        self.assertFalse(db.changed())
        with self.assertRaises(sqlite3.OperationalError):
            db.conn.execute("DELETE FROM users")
        self.writer.execute("BEGIN")
        self.writer.execute("INSERT INTO users VALUES(2,'second','notes')")
        self.assertFalse(db.changed())
        self.writer.execute("COMMIT")
        self.assertTrue(db.changed())
        self.assertEqual(db.read("users",query="Second")[3],1)
        self.assertEqual(db.read("users",query="'")[3],0)
        self.writer.execute("UPDATE users SET label='latest' WHERE id=1")
        self.assertTrue(db.changed())
        self.assertEqual(db.read("users")[2][0][1],"latest")
        self.writer.execute("DELETE FROM users WHERE id=1")
        self.assertEqual(db.read("users")[3],1)

    def test_window_refresh(self):
        root = tk.Tk()
        root.withdraw()
        viewer = Viewer(root,self.path)
        self.addCleanup(viewer.close)
        root.update()
        self.assertEqual(len(viewer.rows),1)
        viewer.set_cell(0,1)
        viewer.pause()
        self.writer.execute("UPDATE users SET label='changed' WHERE id=1")
        self.assertEqual(viewer.rows[0][1],"first")
        viewer.pause()
        self.assertEqual(viewer.value.get("1.0","end-1c"),"changed")
        viewer.nav.selection_set("events")
        root.update()
        self.assertEqual(viewer.table,"events")
        self.assertEqual(viewer.rows,[])
        self.writer.executemany("INSERT INTO events(event) VALUES(?)",[(f"event {i}",) for i in range(55)])
        root.after(1200,root.quit)
        root.mainloop()
        self.assertEqual(viewer.nav.set("events","count"),"55")
        self.assertEqual(len(viewer.rows),50)
        viewer.move(1)
        self.assertEqual(len(viewer.rows),5)
        viewer.text.set("event 54")
        viewer.search()
        self.assertEqual(len(viewer.rows),1)
        self.writer.execute("DELETE FROM events")
        viewer.refresh(force=False)
        self.assertEqual(len(viewer.rows),0)
        self.assertEqual(viewer.text.get(),"event 54")
        viewer.switch_mode()
        self.assertEqual(len(viewer.rows),2)
        self.assertEqual(viewer.rows[1][0],"event")
        viewer.switch_mode()
        viewer.clear()
        self.assertEqual(viewer.rows,[])


if __name__ == "__main__":
    unittest.main()
