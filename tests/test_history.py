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

    def test_claude_history_requires_a_registered_session_and_matching_user_record(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {"HERDR_APP_HOME":tmp}):
            project = Path(tmp) / "projects" / "project"
            project.mkdir(parents=True)
            path = project / (SESSION+".jsonl")
            def row(session=SESSION, prompt="Write docs", **flags):
                return json.dumps(dict(sessionId=session,cwd=tmp,gitBranch="main",type="user",
                    message={"role":"user","content":prompt},**flags))+"\n"
            path.write_text(row("other","PRIVATE")+row(prompt="PRIVATE",isSidechain=True)+row())
            self.assertEqual(bridge.history("claude")["sessions"],[])
            claude_adapter.record(dict(session_id=SESSION,transcript_path=str(path),hook_event_name="SessionStart"))
            result = bridge.history("claude")
            self.assertEqual(len(result["sessions"]),1)
            self.assertEqual(result["sessions"][0]["prompt"],"Write docs")
            self.assertEqual(result["sessions"][0]["cwd"],tmp)
            self.assertNotIn("PRIVATE",str(result))
            path.unlink()
            self.assertEqual(bridge.history("claude")["sessions"],[])
            with self.assertRaises(ValueError):
                bridge.history("external")
