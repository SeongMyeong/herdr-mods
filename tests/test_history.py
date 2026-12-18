import asyncio
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mods" / "agent-browser"))
import bridge
import claude_adapter
import codex_adapter

SESSION = "019afa0a-dc76-778a-b222-f975dd12ec30"


class HistoryTests(unittest.TestCase):
    def test_codex_history_pages_only_resumable_local_parent_metadata(self):
        async def request(method, params):
            self.assertEqual(method, "thread/list")
            self.assertTrue(params["currentAccountOnly"])
            self.assertTrue(params["useStateDbOnly"])
            self.assertEqual(params["cursor"], "older")
            row = {"id":SESSION,"source":"cli","cwd":os.getcwd(),"name":"Project",
                   "preview":"Audit token=PRIVATE","updatedAt":321,"status":{"type":"notLoaded"},
                   "gitInfo":{"branch":"topic"},"path":"PRIVATE","turns":[{"items":["PRIVATE"]}]}
            return {"nextCursor":"next","data":[row,dict(row,id="--help"),dict(row,parentThreadId="x"),
                   dict(row,source={"subAgent":{}}),dict(row,ephemeral=True),dict(row,cwd="relative"),
                   dict(row,attachedToThreadId="x")]}
        result = asyncio.run(codex_adapter.history_page(request, "older"))
        self.assertEqual(result["cursor"], "next")
        self.assertEqual(len(result["sessions"]), 1)
        item = result["sessions"][0]
        self.assertEqual((item["id"],item["title"],item["cwd"],item["branch"],item["updatedAt"]),
                         (SESSION,"Project",os.getcwd(),"topic",321000))
        self.assertIn("Audit",item["prompt"])
        self.assertNotIn("PRIVATE",str(result))

    def test_claude_history_lists_sessions_started_with_or_without_the_plugin(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {"HERDR_APP_HOME":tmp,
                                                                          "CLAUDE_CONFIG_DIR":tmp}):
            project = Path(tmp) / "projects" / "project"
            project.mkdir(parents=True)
            path = project / (SESSION+".jsonl")
            def row(session=SESSION, prompt="Write docs", **flags):
                return json.dumps(dict(sessionId=session,cwd=tmp,gitBranch="main",type="user",
                    message={"role":"user","content":prompt},**flags))+"\n"
            title = json.dumps({"type":"ai-title","aiTitle":"Docs pass","sessionId":SESSION})+"\n"
            later = json.dumps(dict(sessionId=SESSION,cwd=os.path.join(tmp,"sub"),gitBranch="later",type="user",
                message={"role":"user","content":"Next step"}))+"\n"
            path.write_text(row("other","PRIVATE")+row(prompt="PRIVATE",isSidechain=True)+
                            row(prompt="<command-name>/model</command-name>")+row()+title+later)
            (project / "notes.jsonl").write_text(row())
            # Started by hand: no hook ever ran, the transcript alone is enough.
            result = bridge.history("claude")
            self.assertEqual(len(result["sessions"]),1)
            item = result["sessions"][0]
            self.assertEqual((item["prompt"],item["title"],item["cwd"],item["active"]),
                             ("Write docs","Docs pass",tmp,False))
            self.assertNotIn("PRIVATE",str(result))
            self.assertEqual(item["branch"],"main")
            self.assertEqual(claude_adapter.session_cwd(SESSION),{"cwd":tmp,"active":False})
            # A name a person gave wins over the automatic titles Claude Code keeps writing after it.
            custom = json.dumps({"type":"custom-title","customTitle":"My docs","sessionId":SESSION})+"\n"
            with path.open("a") as stream:
                stream.write(custom+title.replace("Docs pass","Docs pass 2"))
            self.assertEqual(bridge.history("claude")["sessions"][0]["title"],"My docs")
            # A live Claude Code process holding the session marks it as running elsewhere.
            sessions = Path(tmp) / "sessions"
            sessions.mkdir()
            record = sessions / ("%d.json" % os.getpid())
            record.write_text(json.dumps({"pid":os.getpid(),"sessionId":SESSION}))
            self.assertTrue(bridge.history("claude")["sessions"][0]["active"])
            self.assertTrue(claude_adapter.session_cwd(SESSION)["active"])
            if os.name != "nt":
                # Left behind by a crash: the pid now belongs to a process that started at another time.
                record.write_text(json.dumps({"pid":os.getpid(),"sessionId":SESSION,"procStart":"Mon Jan  1 00:00:00 2001"}))
                self.assertFalse(bridge.history("claude")["sessions"][0]["active"])
            path.unlink()
            self.assertEqual(bridge.history("claude")["sessions"],[])
            with self.assertRaises(ValueError):
                claude_adapter.session_cwd(SESSION)
            with self.assertRaises(ValueError):
                bridge.history("external")


class AppStartTests(unittest.TestCase):
    def test_app_start_names_the_nearest_herdr_ancestor_and_its_start(self):
        import processes
        me, parent = os.getpid(), os.getppid()
        table = {parent: processes.Process(parent, 7, parent, 0, "Fri Dec 18 17:02:16 2026", "/bin/zsh"),
                 7: processes.Process(7, 1, 7, 0, "Fri Dec 18 17:02:10 2026", "/Applications/Herdr.app/Contents/MacOS/Herdr"),
                 1: processes.Process(1, 0, 1, 0, "Thu Dec 17 09:00:00 2026", "/sbin/launchd")}
        with patch.object(processes, "process_table", return_value=table):
            self.assertEqual(bridge.app_start(), {"id": "7:Fri Dec 18 17:02:10 2026"})
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {"HERDR_APP_HOME": tmp}), \
                patch.object(processes, "process_table", return_value={parent: table[parent]}):
            self.assertEqual(bridge.app_start(), {"id": None})
            sock = Path(tmp) / "herdr-app.sock"
            sock.write_text("")
            self.assertEqual(bridge.app_start(), {"id": "sock:%d" % sock.stat().st_mtime_ns})
