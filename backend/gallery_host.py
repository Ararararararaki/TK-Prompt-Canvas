"""Run the installed Toolkit's read-only gallery adapters outside ComfyUI."""
import asyncio
import os
import re
import sys
from types import ModuleType, SimpleNamespace
from aiohttp import web

routes = web.RouteTableDef()
server = sys.modules["server"] = ModuleType("server")
server.PromptServer = SimpleNamespace(instance=SimpleNamespace(routes=routes))
# HTTP handlers use PIL. Do not load the GPU node runtime.
sys.modules["torch"] = ModuleType("torch")
sys.path[:0] = [sys.argv[1], os.path.dirname(sys.argv[1])]
import anima_danbooru_gallery
import anima_gallery_civitai
import anima_gallery_sources

anima_gallery_sources.ensure_adapters_loaded()
token = os.environ.pop("CANVAS_GALLERY_TOKEN")


@web.middleware
async def authorize(request, handler):
    if request.headers.get("X-Canvas-Gallery") != token:
        raise web.HTTPForbidden()
    return await handler(request)


async def main():
    app = web.Application(middlewares=[authorize])
    for route in routes:
        if route.method == "GET" and re.fullmatch(
            r"/anima/(danbooru/(posts|image|suggest|fuzzy)|gallery/(sources|[\w-]+/(search|image|suggest)))", route.path
        ):
            app.router.add_get(route.path, route.handler)
    runner = web.AppRunner(app)
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", 0).start()
    print("READY", runner.addresses[0][1], flush=True)
    await asyncio.to_thread(sys.stdin.buffer.read)
    await runner.cleanup()


if __name__ == "__main__":
    asyncio.run(main())
