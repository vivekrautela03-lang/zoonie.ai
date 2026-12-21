from __future__ import annotations

import io
import os
import tempfile
from pathlib import Path

# Point ZOONIE storage to an isolated temporary directory for clean reproducible tests
_TEST_STORAGE = tempfile.mkdtemp(prefix="zoonie_test_storage_")
os.environ["ZOONIE_STORAGE_DIR"] = _TEST_STORAGE

from fastapi.testclient import TestClient  # noqa: E402
from backend.main import app  # noqa: E402
from backend.database.engine import SessionLocal  # noqa: E402
from backend.database.models import User  # noqa: E402


client = TestClient(app)


def _auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_01_health_and_splash_init():
    with TestClient(app) as c:
        r = c.get("/api/health")
        assert r.status_code == 200
        assert r.json()["offline_first"] is True

        init_r = c.get("/api/system/init")
        assert init_r.status_code == 200
        data = init_r.json()
        assert data["ready"] is True
        ids = {chk["id"] for chk in data["checks"]}
        assert {"database", "auth", "runtime", "models", "storage"}.issubset(ids)


def test_02_signup_argon2_duplicate_login_sessions_and_recovery():
    with TestClient(app) as c:
        # Signup Alice
        s1 = c.post(
            "/api/auth/signup",
            json={
                "full_name": "Alice Local",
                "username": "alice_offline",
                "email": "alice@local.test",
                "password": "Password123!",
                "confirm_password": "Password123!",
                "remember_device": True,
            },
        )
        assert s1.status_code == 201, s1.text
        body = s1.json()
        assert body["user"]["username"] == "alice_offline"
        assert body["user"]["email_verified"] is False
        assert body["recovery_key"].startswith("ZOONIE-")
        alice_token = body["token"]
        recovery_key = body["recovery_key"]

        # Verify password is Argon2id hashed in SQLite (never plaintext)
        with SessionLocal() as db:
            u = db.query(User).filter_by(username="alice_offline").first()
            assert u is not None
            assert u.password_hash.startswith("$argon2id$")
            assert "Password123!" not in u.password_hash

        # Duplicate username rejected
        dup = c.post(
            "/api/auth/signup",
            json={
                "full_name": "Alice Clone",
                "username": "ALICE_OFFLINE",
                "password": "Password123!",
                "confirm_password": "Password123!",
            },
        )
        assert dup.status_code == 409

        # Wrong password rejected
        bad_login = c.post(
            "/api/auth/login",
            json={"identifier": "alice_offline", "password": "WrongPassword9!"},
        )
        assert bad_login.status_code == 401

        # Valid login via email
        good_login = c.post(
            "/api/auth/login",
            json={"identifier": "alice@local.test", "password": "Password123!"},
        )
        assert good_login.status_code == 200
        login_token = good_login.json()["token"]

        # Session persistence check
        me = c.get("/api/auth/me", headers=_auth_header(login_token))
        assert me.status_code == 200
        assert me.json()["user"]["username"] == "alice_offline"

        # Confirm recovery key
        conf = c.post("/api/auth/recovery-key/confirm", headers=_auth_header(alice_token))
        assert conf.status_code == 200

        # Offline password recovery
        rec = c.post(
            "/api/auth/recover-password",
            json={
                "identifier": "alice_offline",
                "recovery_key": recovery_key,
                "new_password": "NewPassword456#",
                "confirm_password": "NewPassword456#",
            },
        )
        assert rec.status_code == 200, rec.text
        assert rec.json()["new_recovery_key"].startswith("ZOONIE-")

        # Old sessions must be revoked after recovery
        revoked_me = c.get("/api/auth/me", headers=_auth_header(login_token))
        assert revoked_me.status_code == 401

        # Login with new password works
        relogin = c.post(
            "/api/auth/login",
            json={"identifier": "alice_offline", "password": "NewPassword456#"},
        )
        assert relogin.status_code == 200

        # Guest access works completely offline
        guest = c.post("/api/auth/guest")
        assert guest.status_code == 200
        assert guest.json()["user"]["is_guest"] is True


def test_03_multi_user_isolation_conversations_projects_rag_memory_and_backup():
    with TestClient(app) as c:
        # Create User A & User B
        r_a = c.post(
            "/api/auth/signup",
            json={
                "full_name": "User A",
                "username": "user_alpha",
                "password": "AlphaPass123!",
                "confirm_password": "AlphaPass123!",
            },
        )
        r_b = c.post(
            "/api/auth/signup",
            json={
                "full_name": "User B",
                "username": "user_beta",
                "password": "BetaPass123!",
                "confirm_password": "BetaPass123!",
            },
        )
        tok_a = r_a.json()["token"]
        tok_b = r_b.json()["token"]

        # User A creates a Project
        proj = c.post(
            "/api/projects",
            headers=_auth_header(tok_a),
            json={
                "name": "Research",
                "description": "Private research notes",
                "custom_instructions": "Cite uploaded files carefully.",
            },
        )
        assert proj.status_code == 201
        proj_id = proj.json()["project"]["id"]

        # User A creates a Conversation inside Project
        conv = c.post(
            "/api/conversations",
            headers=_auth_header(tok_a),
            json={"title": "Quantum Notes", "project_id": proj_id},
        )
        assert conv.status_code == 201
        conv_id = conv.json()["conversation"]["id"]

        # Rename, Pin, Search conversation
        upd = c.patch(
            f"/api/conversations/{conv_id}",
            headers=_auth_header(tok_a),
            json={"title": "Quantum Research Notes", "is_pinned": True},
        )
        assert upd.status_code == 200
        assert upd.json()["conversation"]["is_pinned"] is True

        search = c.get("/api/conversations?q=Quantum", headers=_auth_header(tok_a))
        assert len(search.json()["conversations"]) == 1

        # User A uploads a document to Library & indexes in ChromaDB
        doc_bytes = (
            b"ZOONIE Offline Architecture Spec.\n"
            b"The secret codename for the local storage engine is INFINITY-VAULT-42.\n"
            b"All documents are chunked and stored inside ChromaDB locally."
        )
        up = c.post(
            "/api/library/upload",
            headers=_auth_header(tok_a),
            files={"file": ("../secret_spec.txt", io.BytesIO(doc_bytes), "text/plain")},
            data={"folder": "Research", "project_id": proj_id},
        )
        assert up.status_code == 201, up.text
        file_obj = up.json()["file"]
        file_id = file_obj["id"]
        assert ".." not in file_obj["filename"]
        assert file_obj["is_indexed"] is True
        assert file_obj["chunk_count"] >= 1

        # RAG retrieval returns the uploaded document content
        rag = c.post(
            "/api/library/search-rag",
            headers=_auth_header(tok_a),
            json={"query": "What is the codename INFINITY-VAULT-42?", "file_ids": [file_id]},
        )
        assert rag.status_code == 200
        matches = rag.json()["matches"]
        assert len(matches) >= 1
        assert "INFINITY-VAULT-42" in matches[0]["content"]

        # User A creates a persistent Memory & searches semantically
        mem = c.post(
            "/api/memories",
            headers=_auth_header(tok_a),
            json={
                "category": "user_preferences",
                "title": "Code Style",
                "content": "Always write type-annotated Python 3.12 code with pytest tests.",
            },
        )
        assert mem.status_code == 201
        mem_id = mem.json()["memory"]["id"]

        sem = c.get(
            "/api/memories/semantic-search?q=Python+type+annotations",
            headers=_auth_header(tok_a),
        )
        assert sem.status_code == 200
        assert len(sem.json()["matches"]) >= 1

        # ACCOUNT ISOLATION CHECK: User B MUST NOT access User A's private data!
        assert c.get(f"/api/conversations/{conv_id}", headers=_auth_header(tok_b)).status_code == 404
        assert c.get(f"/api/projects/{proj_id}", headers=_auth_header(tok_b)).status_code == 404
        assert c.get(f"/api/library/{file_id}", headers=_auth_header(tok_b)).status_code == 404
        assert c.delete(f"/api/memories/{mem_id}", headers=_auth_header(tok_b)).status_code == 404
        assert len(c.get("/api/conversations", headers=_auth_header(tok_b)).json()["conversations"]) == 0

        # Calculator & Text Extractor tools
        calc = c.post(
            "/api/tools/calculate",
            headers=_auth_header(tok_a),
            json={"expression": "sqrt(144) + (10 * 3)"},
        )
        assert calc.status_code == 200
        assert calc.json()["result"] == "42"

        ext = c.get(f"/api/tools/extract/{file_id}", headers=_auth_header(tok_a))
        assert ext.status_code == 200
        assert ext.json()["word_count"] > 10

        # Voice status reports honest local availability
        vs = c.get("/api/voice/status", headers=_auth_header(tok_a))
        assert vs.status_code == 200
        assert vs.json()["offline_only"] is True

        # System Dashboard returns real hardware & DB metrics
        dash = c.get("/api/system/dashboard", headers=_auth_header(tok_a))
        assert dash.status_code == 200
        d = dash.json()
        assert d["hardware"]["ram_total_gb"] > 0
        assert d["services"]["database"]["healthy"] is True
        assert d["services"]["vector_db"]["healthy"] is True

        # Encrypted Backup & Restore roundtrip
        bak = c.post(
            "/api/system/backup",
            headers=_auth_header(tok_a),
            json={"passphrase": "SuperSecretBackup99!"},
        )
        assert bak.status_code == 200
        assert bak.content.startswith(b"ZBK1")

        # Wrong passphrase must fail restore
        bad_res = c.post(
            "/api/system/restore",
            headers=_auth_header(tok_b),
            data={"passphrase": "WrongPassphrase!"},
            files={"file": ("backup.zbk", io.BytesIO(bak.content), "application/octet-stream")},
        )
        assert bad_res.status_code == 400

        # Correct passphrase restores cleanly
        good_res = c.post(
            "/api/system/restore",
            headers=_auth_header(tok_b),
            data={"passphrase": "SuperSecretBackup99!"},
            files={"file": ("backup.zbk", io.BytesIO(bak.content), "application/octet-stream")},
        )
        assert good_res.status_code == 200
        assert good_res.json()["restored"]["conversations"] == 1
        assert good_res.json()["restored"]["projects"] == 1
        assert good_res.json()["restored"]["memories"] == 1


def test_04_dynamic_model_discovery_and_live_offline_streaming():
    with TestClient(app) as c:
        r = c.post(
            "/api/auth/login",
            json={"identifier": "user_alpha", "password": "AlphaPass123!"},
        )
        assert r.status_code == 200
        tok = r.json()["token"]

        models_resp = c.get("/api/models", headers=_auth_header(tok))
        assert models_resp.status_code == 200
        mdata = models_resp.json()

        # Verify local Ollama is running and perform REAL token-by-token WebSocket streaming!
        installed_chat = [m["name"] for m in mdata["installed"] if not m["is_embedding_model"]]
        assert mdata["runtime"]["running"] is True, "Local Ollama runtime should be reachable"
        assert len(installed_chat) >= 1, "At least one local chat model should be discovered"

        conv = c.post(
            "/api/conversations",
            headers=_auth_header(tok),
            json={"title": "Offline Stream Test", "model_name": installed_chat[0]},
        ).json()["conversation"]

        tokens_received: list[str] = []
        saved_msg_id = None
        with c.websocket_connect(f"/ws/chat?token={tok}") as ws:
            ws.send_json(
                {
                    "type": "send",
                    "conversation_id": conv["id"],
                    "content": "Reply with one short sentence confirming you are running locally.",
                    "model": installed_chat[0],
                }
            )
            while True:
                evt = ws.receive_json()
                if evt["type"] == "token":
                    tokens_received.append(evt["delta"])
                elif evt["type"] == "done":
                    saved_msg_id = evt["message"]["id"] if evt.get("message") else None
                    break
                elif evt["type"] == "error":
                    raise AssertionError(f"WebSocket inference error: {evt}")

        full_reply = "".join(tokens_received).strip()
        print(f"\n[LIVE OFFLINE STREAM] model={installed_chat[0]} tokens={len(tokens_received)} reply={full_reply[:120]!r}")
        assert len(tokens_received) > 0
        assert saved_msg_id is not None

        # Verify message edit & delete persistence
        edit_r = c.patch(
            f"/api/messages/{saved_msg_id}",
            headers=_auth_header(tok),
            json={"content": "Edited offline assistant reply"},
        )
        assert edit_r.status_code == 200
        assert edit_r.json()["message"]["content"] == "Edited offline assistant reply"

        # Simulate application restart (new TestClient instance) and verify persistence
        with TestClient(app) as c_restarted:
            re_login = c_restarted.post(
                "/api/auth/login",
                json={"identifier": "user_alpha", "password": "AlphaPass123!"},
            )
            assert re_login.status_code == 200
            re_tok = re_login.json()["token"]
            re_conv = c_restarted.get(
                f"/api/conversations/{conv['id']}", headers=_auth_header(re_tok)
            )
            assert re_conv.status_code == 200
            persisted_msgs = re_conv.json()["messages"]
            assert any(m["content"] == "Edited offline assistant reply" for m in persisted_msgs)

            # Delete message after verifying persistence across restart
            del_r = c_restarted.delete(
                f"/api/messages/{saved_msg_id}", headers=_auth_header(re_tok)
            )
            assert del_r.status_code == 200


def test_05_code_studio_and_offline_media_studios():
    with TestClient(app) as c:
        r = c.post(
            "/api/auth/login",
            json={"identifier": "user_alpha", "password": "AlphaPass123!"},
        )
        assert r.status_code == 200
        tok = r.json()["token"]

        # Code Studio workspace listing & starter files
        ws = c.get("/api/code-studio/workspaces", headers=_auth_header(tok))
        assert ws.status_code == 200
        default_ws = ws.json()["default"]
        files = c.get(f"/api/code-studio/workspaces/{default_ws}/files", headers=_auth_header(tok))
        assert files.status_code == 200
        paths = [f["path"] for f in files.json()["files"]]
        assert "main.py" in paths and "index.html" in paths

        # Run starter main.py locally
        run_r = c.post(
            "/api/code-studio/run",
            headers=_auth_header(tok),
            json={"workspace": default_ws, "file_path": "main.py"},
        )
        assert run_r.status_code == 200
        assert run_r.json()["exit_code"] == 0
        assert "ZOONIE Offline Code Studio" in run_r.json()["stdout"]

        # Media engine auto-detection & gallery
        ms = c.get("/api/media/status", headers=_auth_header(tok))
        assert ms.status_code == 200
        assert ms.json()["engines"]["local_motion_video"]["available"] is True

        # Generate a local offline H.264 MP4 motion video
        vid = c.post(
            "/api/media/videos/generate",
            headers=_auth_header(tok),
            json={
                "prompt": "ZOONIE offline AI workspace showcase",
                "scenes_count": 2,
                "duration_sec": 4,
                "aspect": "16:9",
                "use_web": False,
            },
        )
        assert vid.status_code == 200, vid.text
        vitem = vid.json()["item"]
        assert vitem["filename"].endswith(".mp4")
        vfile = c.get(vitem["url"], headers=_auth_header(tok))
        assert vfile.status_code == 200
        assert len(vfile.content) > 4000
