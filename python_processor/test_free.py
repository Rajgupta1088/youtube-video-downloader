import unittest
from unittest.mock import patch
from httpx import ASGITransport, AsyncClient
from python_processor import main as m


class FreeTests(unittest.IsolatedAsyncioTestCase):
    def test_social_links_and_silent_formats(self):
        for url in ["https://www.facebook.com/reel/1234567",
                    "https://www.facebook.com/watch/?v=1234567",
                    "https://www.instagram.com/reel/abcde/",
                    "https://www.instagram.com/p/abcde/"]:
            self.assertTrue(m.SOCIAL.fullmatch(url))
            self.assertFalse(m.SOCIAL.fullmatch(url + "?next=http://localhost"))
        self.assertFalse(m.SOCIAL.fullmatch("https://www.instagram.com.evil/p/abcde/"))
        data = m.describe({"formats": [{"url": "https://example.org/video",
            "format_id": "dash-111v", "height": 840, "ext": "mp4",
            "acodec": "none", "vcodec": "avc1"}]}, social=True)
        self.assertEqual(len(data["rows"]), 1)
        self.assertTrue(data["rows"][0]["silent"])
        self.assertIsNone(data["duration"])

    async def test_duration_guard(self):
        with patch.object(m, "run", return_value=b'{"format":{"duration":"301"}}'), \
                patch.object(m, "DURATION", 300):
            with self.assertRaises(ValueError):
                await m.check_duration(".", "clip.mp4")

    async def test_missing_secret(self):
        with patch.object(m, "SECRET", b""), self.assertRaises(RuntimeError):
            async with m.lifespan(m.app):
                self.fail()

    async def test_contract(self):
        secret = "x" * 40
        path = "/api/youtube-mp4"
        data = {"url": "https://www.youtube.com/watch?v=abcdefghijk", "mode": "720", "delivery": "link"}
        with patch.multiple(m, FREE=True, SECRET=secret.encode(), FF="ffmpeg", next_start=0), \
                patch.object(m.shutil, "which", return_value="mock"):
            async with m.lifespan(m.app), AsyncClient(transport=ASGITransport(app=m.app), base_url="http://test") as c:
                root = m.app.state.root
                self.assertFalse((await c.get(path)).json()["queue"])
                self.assertEqual((await c.post(path, json=data)).status_code, 401)
                self.assertEqual((await c.get("/api/download")).status_code, 401)
                c.headers["Authorization"] = "Bearer " + secret
                for payload in [[], dict(data, url="http://127.0.0.1/"), dict(data, path="../x")]:
                    self.assertEqual((await c.post(path, json=payload)).status_code, 400)
                for payload in [data, dict(data, url="https://www.facebook.com/reel/1234567"),
                                dict(data, url="https://www.instagram.com/reel/abcde/"),
                                dict(data, authorized=False), dict(data, authorized="true")]:
                    self.assertEqual((await c.post(path, json=payload)).status_code, 403)
                data["authorized"] = True

                async def fake(folder, *args):
                    (folder / "clip.mp4").write_bytes(b"fixture")
                with patch.object(m, "run", fake):
                    ticket = (await c.post(path, json=data)).json()
                self.assertEqual((await c.get(ticket["path"])).content, b"fixture")
                self.assertEqual((await c.delete(ticket["path"])).status_code, 403)
                with patch.object(m.time, "time", return_value=ticket["expires"]/1000+1):
                    m.sweep()
                self.assertFalse(list(root.iterdir()))
                self.assertEqual((await c.get(ticket["path"])).status_code, 410)
            self.assertFalse(root.exists())
