import unittest
from unittest.mock import AsyncMock, patch
from tempfile import TemporaryDirectory
from pathlib import Path

from python_processor import main


class LimitTests(unittest.IsolatedAsyncioTestCase):
    async def test_reuse_only_for_same_video_before_expiry(self):
        raw = b'{"duration":12,"formats":[{"format_id":"18","url":"https://example.org/private","ext":"mp4","height":360,"acodec":"aac","vcodec":"avc"}]}'
        runner = AsyncMock(side_effect=[raw, main.ToolError("stop"), main.ToolError("stop")])
        with TemporaryDirectory() as root, patch.object(main, "run", runner), \
                patch.object(main, "time") as clock, patch.multiple(main, cache={}, sources={}):
            clock.monotonic.return_value = 10
            response = await main.process("abcdefghijk", "", True, False, Path(root))
            self.assertNotIn(b"private", response.body)
            with self.assertRaises(main.ToolError):
                await main.process("abcdefghijk", "mp3", False, True, Path(root))
            self.assertIn("--load-info-json", runner.await_args.args)
            self.assertEqual((Path(root) / "source.json").read_bytes(), raw)
            clock.monotonic.return_value = 131
            with self.assertRaises(main.ToolError):
                await main.process("abcdefghijk", "720", False, True, Path(root))
            self.assertNotIn("--load-info-json", runner.await_args.args)

    def test_diagnostics_are_safe_and_keep_warning_context(self):
        detail = "WARNING: HTTP Error 403 https://private.example/key\nERROR: failed\nSign in to continue"
        code, summary = main.diagnostic(main.ToolError(detail, 1))
        self.assertEqual(code, "VERIFICATION")
        self.assertEqual(summary, "tool=yt-dlp exit=1 code=VERIFICATION http=403 hints=HTTP_403")
        self.assertEqual(main.diagnostic(main.ToolError("", -9))[0], "PROCESS_SIGNAL")
        self.assertEqual(main.diagnostic(main.ToolError("unknown secret", 1))[0], "TOOL_ERROR")

    def test_categories(self):
        for detail, expected in [
            ("HTTP Error 429: Too Many Requests", "HTTP_429"),
            ("The current session has been rate-limited by YouTube", "SESSION_LIMIT"),
            ("[youtube] abc429defgh: Sign in to confirm", "VERIFICATION"),
            ("WARNING: HTTP Error 429\nERROR: HTTP Error 403", "HTTP_403"),
            ("read timed out", "TIMEOUT"),
        ]:
            self.assertEqual(main.classify_failure(detail), expected)
        self.assertEqual(main.cooldown(100), 3600)

    async def test_cooldown_blocks_repeats_then_resets_on_success(self):
        req = main.Request({"type": "http", "headers": []})
        req._body = b'{"action":"inspect","url":"https://www.youtube.com/watch?v=abcdefghijk"}'
        limited = main.ToolError("WARNING: HTTP Error 429\n" +
                                 "WARNING: HTTP Error 403\n" * 3 +
                                 "ERROR: Unable to extract player response")
        provider = AsyncMock(side_effect=[limited, limited, main.Response(), limited])
        with TemporaryDirectory() as root, patch.object(main, "authorized", return_value=True), \
                patch.object(main, "process", provider), patch.object(main, "time") as clock, \
                patch.multiple(main, next_start=0, limits={}), \
                patch.object(main.app.state, "root", Path(root), create=True):
            for now, seconds in [(10,60), (20,50), (70,120), (190,None), (200,60)]:
                clock.monotonic.return_value = now
                response = await main.media(req)
                self.assertEqual(response.status_code, 429 if seconds else 200)
                self.assertEqual(response.headers.get("Retry-After"), str(seconds) if seconds else None)
            self.assertEqual(provider.await_count, 4)
    async def test_cooldowns_are_isolated_by_provider(self):
        req = main.Request({"type": "http", "headers": []})
        limited = main.ToolError("HTTP Error 429")
        provider = AsyncMock(side_effect=[limited, main.Response(), limited, main.Response(), main.Response(), main.Response()])
        with TemporaryDirectory() as root, patch.object(main, "authorized", return_value=True), patch.object(main, "process", provider), patch.object(main, "time") as clock, patch.multiple(main, FREE=True, next_start=0, limits={}), patch.object(main.app.state, "root", Path(root), create=True):
            yt = "https://www.youtube.com/watch?v=abcdefghijk"
            ig = "https://www.instagram.com/reel/ABC123/"
            fb = "https://www.facebook.com/reel/12345"
            for now, url, status, retry in [(10, yt, 429, "60"), (16, ig, 200, None), (22, fb, 429, "60"), (28, yt, 429, "42"), (34, fb, 429, "48"), (40, ig, 200, None), (70, yt, 200, None), (76, fb, 429, "6"), (82, fb, 200, None)]:
                clock.monotonic.return_value = now
                req._body = ('{"action":"inspect","url":"' + url + '"}').encode()
                response = await main.media(req)
                self.assertEqual(response.status_code, status)
                self.assertEqual(response.headers.get("Retry-After"), retry)
            self.assertEqual(provider.await_count, 6)
            