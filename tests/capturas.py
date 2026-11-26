"""Pruebas de extremo a extremo de UTEQGram.

Uso:  pip install playwright && playwright install chromium && python tests/test_pwa.py

Se sirve una copia de public/ y se sustituye Firebase por un servidor local simulado,
así no se escribe en la base de datos real. "Sin conexión" = servidores que cortan la
conexión + navegador en modo offline.
"""
import json, shutil, struct, tempfile, threading, functools, pathlib, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler, BaseHTTPRequestHandler
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
state = {"down": False, "posts": {"a": {"title": "Remoto 1", "location": "Biblioteca"}}, "reject": False}


class Site(SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def handle_one_request(self):
        if state["down"]:
            self.close_connection = True
            return
        super().handle_one_request()
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Api(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def handle_one_request(self):
        if state["down"]:
            self.close_connection = True
            return
        super().handle_one_request()
    def reply(self, code, body):
        self.send_response(code)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Accept")
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())
    def do_OPTIONS(self): self.reply(200, {})
    def do_GET(self): self.reply(200, state["posts"])
    def do_POST(self):
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if state["reject"]:
            return self.reply(401, {"error": "Permission denied"})
        key = "k%d" % len(state["posts"])
        state["posts"][key] = data
        self.reply(200, {"name": key})


def serve(handler):
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server.server_address[1]


tmp = pathlib.Path(tempfile.mkdtemp()) / "public"
shutil.copytree(ROOT / "public", tmp, ignore=shutil.ignore_patterns("lib"))
api = serve(Api)
cfg = tmp / "src/js/config.js"
cfg.write_text(cfg.read_text().replace(
    "https://uteq-gram-758a9-default-rtdb.firebaseio.com/post.json", f"http://127.0.0.1:{api}/post.json"))
site = serve(functools.partial(Site, directory=str(tmp)))
BASE = f"http://localhost:{site}"
results = []
SHOTS = ROOT / "capturas"
SHOTS.mkdir(exist_ok=True)


def shot(page, name):
    page.wait_for_timeout(900)  # deja cargar estilos, imágenes y animaciones
    page.screenshot(path=str(SHOTS / (name + ".png")))


def check(case, expected, fn):
    try:
        fn()
        results.append((case, expected, "Aprobada", ""))
    except Exception as e:
        results.append((case, expected, "Fallida", str(e).splitlines()[0][:150]))


def wait(page, js):
    page.wait_for_function(js, timeout=8000)


def expect(cond, msg="condición no cumplida"):
    assert cond, msg


def publish(page, title, place):
    page.goto(BASE + "/#/feed")
    page.click("#share-image-button")
    page.fill("#title", title)
    page.fill("#location", place)
    page.click("#post-btn")


def offline(ctx, value):
    state["down"] = value
    ctx.set_offline(value)


def png_size(path):
    return struct.unpack(">II", path.read_bytes()[16:24])


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chromium", args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])  # headless completo: sí ejecuta Background Sync
    version = browser.version

    def new_page(no_sync=False):
        ctx = browser.new_context(viewport={"width": 390, "height": 800})
        if no_sync:
            ctx.add_init_script("delete window.SyncManager")
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + "/")
        page.evaluate("navigator.serviceWorker.ready.then(() => 1)")
        wait(page, "!!navigator.serviceWorker.controller")
        return ctx, page, errors

    ctx, page, errors = new_page()

    def t_manifest():
        m = json.loads((tmp / "manifest.json").read_text())
        expect(m["display"] == "standalone" and m["start_url"] and m["name"])
        for icon in m["icons"]:
            w, h = png_size(tmp / icon["src"].lstrip("/"))
            expect(f"{w}x{h}" == icon["sizes"], f'{icon["src"]} mide {w}x{h}')
    check("Manifiesto e iconos", "standalone y tamaños reales iguales a los declarados", t_manifest)

    check("Registro del service worker", "Controla la página",
          lambda: expect(page.evaluate("!!navigator.serviceWorker.controller")))

    def t_shell():
        keys = page.evaluate("caches.open('static-v14').then(c => c.keys()).then(k => k.map(r => r.url))")
        for f in ["/index.html", "/offline.html", "/src/js/config.js", "/src/js/feed.js", "/src/css/app.css"]:
            expect(BASE + f in keys, "falta " + f)
    check("Precaché del app shell", "Archivos locales guardados en static-v14", t_shell)

    def t_views():
        for v in ["inicio", "feed", "pendientes", "ayuda"]:
            page.goto(BASE + "/#/" + v)
            wait(page, f"[...document.querySelectorAll('.view')].filter(s => !s.hidden).map(s => s.dataset.view).join() === '{v}'")
            shot(page, "pantalla-" + v)
        page.goto(BASE + "/#/no-existe")
        wait(page, "!document.querySelector('[data-view=inicio]').hidden")
    check("Navegación entre vistas", "Cada ruta muestra solo su vista; ruta inválida muestra Inicio", t_views)

    def t_remote():
        page.goto(BASE + "/#/feed")
        page.reload()
        wait(page, "document.querySelector('#shared-moments').textContent.includes('Remoto 1')")
        wait(page, "!!localStorage.getItem('lastSync')")
    check("Datos remotos", "El feed muestra lo que devuelve la API", t_remote)

    def t_online_post():
        publish(page, "En linea", "Cafeteria")
        for _ in range(80):
            if any(x.get("title") == "En linea" for x in state["posts"].values()): break
            page.wait_for_timeout(100)
        expect(any(x.get("title") == "En linea" for x in state["posts"].values()), "no llegó a la API")
        wait(page, "document.querySelector('#count-pending').textContent === '0'")
    check("Publicar con conexión", "Llega a la API y la cola queda vacía", t_online_post)

    def t_offline_load():
        page.reload()
        wait(page, "document.querySelector('#shared-moments').textContent.includes('Remoto 1')")
        offline(ctx, True)
        page.reload()
        wait(page, "document.querySelector('#shared-moments').textContent.includes('Remoto 1')")
        wait(page, "!document.querySelector('#connection-banner').hidden")
        shot(page, "sin-conexion-feed")
    check("Carga sin conexión", "App y publicaciones guardadas visibles, con aviso", t_offline_load)

    def t_fallback():
        page.goto(BASE + "/pagina-no-guardada.html")
        expect("sin conexión" in page.inner_text("body"), "no apareció offline.html")
        shot(page, "sin-conexion-pagina-no-guardada")
    check("Página no guardada sin conexión", "Se muestra offline.html", t_fallback)

    def t_queue():
        page.goto(BASE + "/")
        publish(page, "Sin red", "Aula 3")
        page.goto(BASE + "/#/pendientes")
        page.reload()
        wait(page, "document.querySelector('#pending-list').textContent.includes('Sin red')")
        shot(page, "cola-pendiente")
    check("Publicar sin conexión", "Queda en Pendientes, incluso al recargar", t_queue)

    def t_sync():
        cdp = ctx.new_cdp_session(page)
        regs = []
        cdp.on("ServiceWorker.workerRegistrationUpdated", lambda e: regs.extend(e["registrations"]))
        cdp.send("ServiceWorker.enable")
        page.wait_for_timeout(500)
        offline(ctx, False)
        reg = [r for r in regs if r["scopeURL"].startswith(BASE)][0]
        cdp.send("ServiceWorker.dispatchSyncEvent", {"origin": BASE, "registrationId": reg["registrationId"],
                                                     "tag": "sync-new-posts", "lastChance": False})
        wait(page, "document.querySelector('#count-pending').textContent === '0'")
        n = sum(x.get("title") == "Sin red" for x in state["posts"].values())
        expect(n == 1, f"la API recibió {n} copias")
        shot(page, "sincronizado-pendientes-vacio")
        page.goto(BASE + "/#/feed")
        shot(page, "sincronizado-feed")
    check("Background Sync al volver la red (evento forzado por DevTools)", "Se envía una sola vez y sale de la cola", t_sync)

    check("Errores de JavaScript", "Ninguno sin capturar", lambda: expect(not errors, "; ".join(errors)))
    ctx.close()

    ctx, page, errors = new_page(no_sync=True)

    def t_nosync():
        offline(ctx, True)
        publish(page, "Sin SyncManager", "Patio")
        wait(page, "document.querySelector('#count-pending').textContent === '1'")
        offline(ctx, False)
        wait(page, "document.querySelector('#count-pending').textContent === '0'")
        n = sum(x.get("title") == "Sin SyncManager" for x in state["posts"].values())
        expect(n == 1, f"la API recibió {n} copias")
    check("Navegador sin Background Sync (simulado)", "La página envía la cola al volver la red", t_nosync)

    def t_reject():
        state["reject"] = True
        publish(page, "Rechazada", "Lab")
        page.wait_for_timeout(1500)
        wait(page, "document.querySelector('#count-pending').textContent === '1'")
        state["reject"] = False
    check("API rechaza la publicación (401)", "Se conserva en la cola", t_reject)
    ctx.close()

    ctx, page, errors = new_page()

    def t_camera():
        page.goto(BASE + "/#/feed")
        page.click("#share-image-button")
        page.click("#open-camera-btn")
        wait(page, "document.querySelector('#camera-video').videoWidth > 0")
        page.click("#capture-btn, #take-photo-btn")
        wait(page, "!!document.querySelector('#photo-preview').getAttribute('src') && !document.querySelector('#camera-video').srcObject")
        page.locator("#photo-preview").scroll_into_view_if_needed()
        shot(page, "camara-foto-tomada")
        page.fill("#title", "Con foto")
        page.fill("#location", "Patio")
        page.click("#post-btn")
        wait(page, "document.querySelector('#count-pending').textContent === '0' && !document.querySelector('#photo-preview').getAttribute('src')")
        for _ in range(80):
            if any(x.get("title") == "Con foto" for x in state["posts"].values()): break
            page.wait_for_timeout(100)
        post = [x for x in state["posts"].values() if x.get("title") == "Con foto"][0]
        expect(post["image"].startswith("data:image/jpeg;base64,"), "la foto no llegó")
        expect(not errors, "; ".join(errors))
        page.goto(BASE + "/#/feed")
        page.reload()
        wait(page, "document.querySelector('#shared-moments').textContent.includes('Con foto')")
        page.locator(".shared-moment-card", has_text="Con foto").scroll_into_view_if_needed()
        shot(page, "camara-publicacion")
    check("Cámara (simulada): capturar y publicar", "La foto llega a la API y la cámara se apaga", t_camera)
    ctx.close()

    from html import escape
    from datetime import datetime
    rows = "".join("<tr>" + "".join(f"<td>{escape(c)}</td>" for c in r) + "</tr>" for r in results)
    total = f"{sum(r[2] == 'Aprobada' for r in results)}/{len(results)} aprobadas"
    report = SHOTS / "reporte.html"
    report.write_text(
        "<meta charset='utf-8'><style>body{font-family:sans-serif}td,th{border:1px solid #999;padding:6px}"
        "table{border-collapse:collapse}</style><h2>Reporte de pruebas UTEQGram</h2>"
        f"<p>{datetime.now():%d/%m/%Y %H:%M} · Chromium {version} · API y cámara simuladas · {total}</p>"
        f"<table><tr><th>Caso</th><th>Resultado esperado</th><th>Estado</th><th>Detalle</th></tr>{rows}</table>",
        encoding="utf-8")
    sheet = browser.new_page(viewport={"width": 1000, "height": 600})
    sheet.goto(report.as_uri())
    sheet.screenshot(path=str(SHOTS / "reporte.png"), full_page=True)
    browser.close()

print(f"Chromium {version}")
for r in results:
    print(" | ".join(r))
print(f"{sum(r[2] == 'Aprobada' for r in results)}/{len(results)} aprobadas")
print(f"Capturas guardadas en {SHOTS}")
raise SystemExit(any(r[2] != "Aprobada" for r in results))
