"""Prueba de la impresión en iPad/iPhone con BR RawPrinter (sin Internet, con un Supabase SIMULADO).

Qué comprueba, en un Chrome real que se hace pasar por iPad y por iPhone:
  1. El botón «Imprimir pre-cuenta» y el botón «Ticket» (Cobradas) quedan listos y, al tocarlos, abren
     thermalprinter://print?v=1&job=<Base64URL JSON> con el formato de la guía de BR RawPrinter.
  2. El trabajo trae jobId (UUID), printerId, copies 1, format escpos y dataBase64 válido (< 64 KiB).
  3. Los bytes ESC/POS llevan los DOS logos (CREMOSO arriba y PHYSIX al final), los datos de la venta y el corte.
  4. Cada toque genera un jobId nuevo (permite reimprimir).
  Además guarda una vista previa PNG de lo que imprimiría la térmica (tests/ui-smoke/out/*.png).

Uso (desde la raíz del proyecto):
    npm run build && python3 tests/ui-smoke/ios_print.py
"""
import base64, json, os, re, signal, subprocess, sys, time
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', '..'))
PORT = int(os.environ.get('PORT', '8097'))
FAKE = 'http://127.0.0.1:54321'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
os.makedirs(OUT, exist_ok=True)

IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
# iPadOS 13+ en modo «sitio de escritorio» se presenta como Mac con pantalla táctil
IPADOS_DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'

# ----------------------------------------------------------------------------------------------------------
# Supabase simulado (solo lo necesario para entrar y ver Caja y Cobradas)
# ----------------------------------------------------------------------------------------------------------
NOW = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
SETTINGS = dict(delivery_enabled=True, delivery_fee_default=3, delivery_min_order=0, delivery_whatsapp=None, id=1, name='Cremoso', legal_name='Heladería Cremoso SAC', ruc='20123456789',
                address='Av. Costanera 123, Ilo', phone='987654321', currency_symbol='S/', tax_rate=0.18, prices_include_tax=True, timezone='America/Lima',
                qr_ordering_enabled=True, qr_max_pending_per_table=3, qr_session_minutes=180, qr_requires_confirmation=True, public_base_url=None, receipt_footer='Gracias por elegirnos')
CATS = [dict(id='c1', name='Helados', description=None, sort_order=1, is_active=True)]
PRODS = [dict(id='p1', category_id='c1', name='Copa Cremoso', description=None, ingredients=None, price=20, final_price=20, image_path=None, is_available=True, sort_order=1)]
def order(i, n, items, total, **kw):
    base = dict(id=i, order_number=n, table_id='t1', channel='internal', status='delivered', payment_status='unpaid', customer_note=None, subtotal=total, discount_total=0, tax_amount=round(total * 0.18 / 1.18, 2),
                total=total, created_at=NOW, preparing_at=None, ready_at=None, delivered_at=None, paid_at=None, tables=dict(number=5, name=None), is_confirmed=True, order_kind='local', total_adjustment=0,
                order_items=items)
    base.update(kw); return base
def item(i, o, line, name, price, qty, notes=None):
    return dict(id=i, order_id=o, product_id='p1', line_no=line, product_name=name, list_price=price, unit_price=price, quantity=qty, notes=notes, line_total=price * qty)
ORDER = order('o1', 12, [item('i1', 'o1', 1, 'Copa Cremoso grande', 20, 2, 'sin nueces'), item('i2', 'o1', 2, 'Café helado', 9.5, 1), item('i3', 'o1', 3, 'Año de ñandú con crema ¿ok?', 6, 1)], 55.5)
PAY_ORDER = order('o2', 13, [item('i9', 'o2', 1, 'Parrilla familiar', 80, 1, 'bien cocida'), item('i10', 'o2', 2, 'Gaseosa 1.5 L', 8, 2)], 96, payment_status='paid')
PAYMENTS = [dict(id='pay1', group_id='g-big', method='card', amount=96, reference='Visa 1234', paid_at=NOW, orders=PAY_ORDER)]
PROFILE = dict(id='u1', email='admin@test.pe', full_name='Admin', is_active=True, role='admin', role_label='Administrador', permissions=['*'])
TABLES = [dict(id='t1', number=5, name=None, capacity=4, qr_token='abc123', is_active=True)]
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}

def handler(route, request):
    url = request.url; m = request.method
    if m == 'OPTIONS': return route.fulfill(status=204, headers=CORS)
    path = url.split(FAKE)[1]
    obj = 'pgrst.object' in (request.headers.get('accept') or '')
    def ok(data): return route.fulfill(status=200, headers={**CORS, 'content-type': 'application/json'}, body=json.dumps(data))
    if path.startswith('/rest/v1/rpc/'):
        fn = path.split('/rpc/')[1].split('?')[0]
        return ok(PROFILE if fn == 'get_my_profile' else {})
    if path.startswith('/auth/v1/token'):
        return ok(dict(access_token='a.b.c', token_type='bearer', expires_in=3600, expires_at=int(time.time()) + 3600, refresh_token='r',
                       user=dict(id='u1', email='admin@test.pe', aud='authenticated', app_metadata={}, user_metadata={}, created_at='2026-01-01T00:00:00Z')))
    if path.startswith('/auth/v1/user'): return ok(dict(id='u1', email='admin@test.pe'))
    table = path.split('/rest/v1/')[1].split('?')[0] if '/rest/v1/' in path else ''
    data = {'restaurant_settings': SETTINGS, 'categories': CATS, 'menu_products': PRODS, 'orders': [ORDER], 'tables': TABLES, 'payments': PAYMENTS, 'receipts': []}.get(table, [])
    if obj and isinstance(data, list): data = data[0] if data else None
    if obj and not isinstance(data, list) and table == 'restaurant_settings': return ok(SETTINGS)
    return ok(data)

# ----------------------------------------------------------------------------------------------------------
# Decodificador y «simulador» de ESC/POS (solo los comandos que usa el sistema)
# ----------------------------------------------------------------------------------------------------------
def decode_url(url):
    assert url.startswith('thermalprinter://print?'), url[:60]
    q = parse_qs(urlparse(url).query)
    assert q['v'] == ['1'], q
    raw = q['job'][0]
    assert re.fullmatch(r'[A-Za-z0-9_-]+', raw), 'job no es Base64URL sin relleno'
    job = json.loads(base64.urlsafe_b64decode(raw + '=' * (-len(raw) % 4)).decode('utf-8'))
    data = base64.b64decode(job['dataBase64'], validate=True)
    return job, data

def run_escpos(data):
    """Devuelve (imagen PNG renderizada, eventos). Simula la térmica de 80 mm (576 puntos)."""
    W = 576
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf', 20)
    fontb = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf', 20)
    events, items = [], []   # items: ('img', y, Image) / ('txt', y, Image, align)
    y = 0; spacing = 30; align = 0; bold = False; wm = hm = 1
    line = []   # (char, bold, wm, hm)
    i = 0; n = len(data); cut = False
    def flush():
        nonlocal y, line
        if not line: return
        h = max(hm_ for _, _, _, hm_ in line)
        cells = sum(12 * wm_ for _, _, wm_, _ in line)
        img = Image.new('L', (cells, 24 * h), 255); x = 0
        for ch, b, wm_, hm_ in line:
            g = Image.new('L', (12, 24), 255); ImageDraw.Draw(g).text((0, 1), ch, font=fontb if b else font, fill=0)
            g = g.resize((12 * wm_, 24 * hm_), Image.NEAREST); img.paste(g, (x, 24 * h - 24 * hm_)); x += 12 * wm_
        off = 0 if align == 0 else (W - cells) // 2 if align == 1 else W - cells
        items.append((y, img, off)); events.append(('text', ''.join(c for c, *_ in line), align))
        line = []
    def newline():
        nonlocal y
        h = max([hm_ for _, _, _, hm_ in line] or [1])
        flush(); y += max(spacing, 24 * h)
    while i < n:
        b = data[i]
        if b == 0x1b:
            c = data[i + 1]
            if c == 0x40: i += 2; spacing = 30; align = 0; bold = False; wm = hm = 1; continue
            if c in (0x4d, 0x2d, 0x20, 0x52, 0x74): i += 3; continue
            if c == 0x33: spacing = data[i + 2]; i += 3; continue
            if c == 0x45: bold = bool(data[i + 2] & 1); i += 3; continue
            if c == 0x61: align = data[i + 2]; i += 3; continue
            if c == 0x4a: flush(); y += data[i + 2]; i += 3; continue
            raise ValueError(f'ESC {c:#x} no soportado en {i}')
        if b == 0x1d:
            c = data[i + 1]
            if c == 0x21: v = data[i + 2]; wm, hm = (v >> 4) + 1, (v & 0x0f) + 1; i += 3; continue
            if c == 0x76 and data[i + 2] == 0x30:
                m, xl, xh, yl, yh = data[i + 3:i + 8]; bw = xl + xh * 256; rows = yl + yh * 256
                flush(); body = data[i + 8:i + 8 + bw * rows]; assert len(body) == bw * rows, 'raster truncado'
                img = Image.frombytes('1', (bw * 8, rows), bytes(body)).convert('L'); img = Image.eval(img, lambda p: 255 - p)
                items.append((y, img, 0)); events.append(('raster', bw * 8, rows)); y += rows; i += 8 + bw * rows; continue
            if c == 0x56: flush(); cut = True; events.append(('cut',)); i += 4 if data[i + 2] in (0x41, 0x42) else 3; y += 40; continue
            raise ValueError(f'GS {c:#x} no soportado en {i}')
        if b == 0x1c: i += 2; continue
        if b == 0x0a: newline(); i += 1; continue
        line.append((bytes([b]).decode('cp437'), bold, wm, hm)); i += 1
    flush()
    canvas = Image.new('RGB', (W + 40, y + 40), 'white'); d = ImageDraw.Draw(canvas)
    d.rectangle([19, 0, W + 20, y + 40], outline=(200, 200, 200))
    for yy, img, off in items: canvas.paste(img.convert('RGB'), (20 + off, 10 + yy))
    return canvas, events, cut

# ----------------------------------------------------------------------------------------------------------
errors = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond: errors.append(msg)

cfg = os.path.join(ROOT, 'dist', 'config.js')
if not os.path.exists(cfg): sys.exit('Primero ejecuta: npm run build')
original_cfg = open(cfg).read()
open(cfg, 'w').write(f'window.__APP_CONFIG__={{SUPABASE_URL:"{FAKE}",SUPABASE_ANON_KEY:"anon-test"}};')
srv = subprocess.Popen(['npx', 'vite', 'preview', '--port', str(PORT), '--strictPort'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid)
time.sleep(3)

CAPTURE = """
window.__jobs = [];
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a');
  if (a && /^thermalprinter:/i.test(a.href)) { window.__jobs.push(a.href); e.preventDefault(); }
});
"""

def new_page(br, ua, viewport, touch_platform=None):
    ctx = br.new_context(user_agent=ua, viewport=viewport, has_touch=True, is_mobile=True, device_scale_factor=2)
    ctx.route(re.compile(r'http://127\.0\.0\.1:54321/.*'), handler)
    ctx.add_init_script('window.print = () => { window.__printed = (window.__printed || 0) + 1 }')
    ctx.add_init_script(CAPTURE)
    if touch_platform: ctx.add_init_script(f"Object.defineProperty(navigator, 'platform', {{ get: () => '{touch_platform}' }})")
    page = ctx.new_page(); js_errors = []
    page.on('pageerror', lambda e: js_errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    return ctx, page, js_errors

def login(page):
    page.goto(f'http://127.0.0.1:{PORT}/login')
    page.fill('#user', 'admin'); page.fill('#pw', 'secreto123')
    page.locator('button:has-text("Ingresar")').click()
    page.wait_for_url('**/caja', timeout=10000)

def verify_job(url, label, expect_text, shot):
    job, data = decode_url(url)
    check(re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}', job['jobId']) is not None, f'{label}: jobId es un UUID')
    check(job['printerId'] == 'default' and job['copies'] == 1 and job['format'] == 'escpos', f'{label}: printerId=default, copies=1, format=escpos')
    check(len(data) <= 64 * 1024, f'{label}: payload dentro del límite inline de 64 KiB ({len(data)} bytes, enlace de {len(url)} caracteres)')
    img, events, cut = run_escpos(data)
    img.save(os.path.join(OUT, shot))
    # Un logo se envía en franjas de 24 filas: se juntan las franjas seguidas para contar logos de verdad
    logos = []; prev = False
    for idx, e in enumerate(events):
        if e[0] == 'raster':
            if prev: logos[-1][1] += e[2]
            else: logos.append([e[1], e[2], idx])
            prev = True
        else: prev = False
    texts = [(idx, e[1]) for idx, e in enumerate(events) if e[0] == 'text']
    full = '\n'.join(t for _, t in texts)
    at = lambda needle: next((idx for idx, t in texts if needle in t), -1)
    check(len(logos) == 2, f'{label}: lleva los DOS logos (imágenes: {[(w, h) for w, h, _ in logos]})')
    if len(logos) == 2:
        shop, physix = logos
        check(shop[1] > physix[1] and 100 <= shop[1] <= 140 and 60 <= physix[1] <= 90, f'{label}: tamaños correctos (CREMOSO {shop[1]} filas ≈ 14 mm, PHYSIX {physix[1]} filas ≈ 25 mm de ancho)')
        title = at('TICKET DE CONSUMO') if at('TICKET DE CONSUMO') >= 0 else at('PRE-CUENTA')
        check(at('CREMOSO') < shop[2] < title, f'{label}: logo CREMOSO va arriba, entre el nombre del local y el título')
        check(shop[2] < at('TOTAL') < physix[2] < at('Contáctanos'), f'{label}: logo PHYSIX va al final, después del total y antes del contacto')
    check(all(e[1] == 576 for e in events if e[0] == 'raster'), f'{label}: los logos ocupan el ancho imprimible completo (576 puntos) para quedar centrados')
    check(cut, f'{label}: termina con corte de papel')
    for t in expect_text: check(t in full, f'{label}: incluye «{t}»')
    return job, data, full

try:
    with sync_playwright() as p:
        br = p.chromium.launch(args=['--no-sandbox'])

        # ---------------- iPad (Safari) ----------------
        ctx, page, js_errors = new_page(br, IPAD_UA, dict(width=1366, height=1024))
        login(page)
        page.wait_for_selector('aside[aria-label="Cuentas"]', timeout=10000)
        time.sleep(1.0)
        if not page.locator('aside[aria-label="Cuentas"] button:has-text("Pre-cuenta")').count():
            page.locator('aside[aria-label="Cuentas"] button[aria-expanded]:has-text("Mesa 5")').first.click()
        page.locator('aside[aria-label="Cuentas"] button:has-text("Pre-cuenta")').first.click()
        page.wait_for_selector('[role=dialog] a:has-text("Imprimir pre-cuenta")', timeout=5000)
        link = page.locator('[role=dialog] a:has-text("Imprimir pre-cuenta")')
        try:
            page.wait_for_function("document.querySelector('[role=dialog] a[aria-disabled=\"true\"]') === null", timeout=8000)
            check(True, 'iPad: «Imprimir pre-cuenta» queda habilitado (logos preparados)')
        except Exception:
            check(False, 'iPad: «Imprimir pre-cuenta» queda habilitado (logos preparados)')
        link.click(); time.sleep(0.3)
        jobs = page.evaluate('window.__jobs')
        check(len(jobs) == 1, 'iPad: un toque en «Imprimir pre-cuenta» abre thermalprinter:// (una sola vez)')
        if jobs:
            _, _, full = verify_job(jobs[0], 'Pre-cuenta', ['PRE-CUENTA', 'NO ES COMPROBANTE DE PAGO', 'Mesa 5', 'TOTAL A PAGAR', 'S/ 55.50', 'Copa Cremoso grande', '* sin nueces', 'Año de ñandú con crema ¿ok?', 'Contáctanos: 930 561 385', 'CREMOSO'], 'prebill_ipad.png')
            link.click(); time.sleep(0.3)
            jobs = page.evaluate('window.__jobs')
            check(len(jobs) == 2 and decode_url(jobs[0])[0]['jobId'] != decode_url(jobs[1])[0]['jobId'], 'iPad: cada toque usa un jobId nuevo (se puede reimprimir)')
        check(page.evaluate('window.__printed || 0') == 0, 'iPad: la impresión térmica NO pasa por window.print()')
        page.locator('[role=dialog] button:text-is("Cerrar")').click(); time.sleep(0.3)

        # Ticket desde el diálogo de cobro y desde Cobradas
        page.goto(f'http://127.0.0.1:{PORT}/comprobantes')
        page.wait_for_selector('li:has-text("#13")', timeout=10000)
        tbtn = page.locator('li:has-text("#13") a:has-text("Ticket")')
        check(tbtn.count() == 1, 'iPad: el botón «Ticket» de Cobradas es un enlace a BR RawPrinter')
        try:
            page.wait_for_function("document.querySelector('li a[aria-disabled=\"true\"]') === null", timeout=8000)
            check(True, 'iPad: «Ticket» queda habilitado (logos preparados)')
        except Exception:
            check(False, 'iPad: «Ticket» queda habilitado (logos preparados) — se queda en «Preparando…»')
        page.evaluate('window.__jobs = []')
        tbtn.click(); time.sleep(0.3)
        jobs = page.evaluate('window.__jobs')
        check(len(jobs) == 1, 'iPad: un toque en «Ticket» abre thermalprinter://')
        if jobs:
            verify_job(jobs[0], 'Ticket', ['TICKET DE CONSUMO', 'Mesa 5', 'Parrilla familiar', '* bien cocida', 'Gaseosa 1.5 L', 'TOTAL', 'S/ 96.00', 'Pagado con: Tarjeta', 'Ref.: Visa 1234', 'Gracias por elegirnos', 'Comprobante', 'Contáctanos: 930 561 385'], 'ticket_ipad.png')
        check(not js_errors, f'iPad: sin errores de JavaScript {js_errors[:2]}')
        ctx.close()

        # ---------------- iPhone ----------------
        ctx, page, js_errors = new_page(br, IPHONE_UA, dict(width=390, height=844))
        login(page)
        page.goto(f'http://127.0.0.1:{PORT}/comprobantes')
        page.wait_for_selector('li:has-text("#13")', timeout=10000)
        try:
            page.wait_for_function("document.querySelector('li a[aria-disabled=\"true\"]') === null", timeout=8000)
            check(True, 'iPhone: «Ticket» queda habilitado (logos preparados)')
        except Exception:
            check(False, 'iPhone: «Ticket» queda habilitado (logos preparados) — se queda en «Preparando…»')
        page.locator('li:has-text("#13") a:has-text("Ticket")').tap()
        time.sleep(0.4)
        jobs = page.evaluate('window.__jobs')
        check(len(jobs) == 1, 'iPhone: un toque en «Ticket» abre thermalprinter://')
        if jobs: verify_job(jobs[0], 'Ticket iPhone', ['TICKET DE CONSUMO', 'S/ 96.00', 'Pagado con: Tarjeta'], 'ticket_iphone.png')
        check(not js_errors, f'iPhone: sin errores de JavaScript {js_errors[:2]}')
        ctx.close()

        # ---------------- Si falta un logo en el hosting, igual se imprime (sin ese logo) y se avisa ----------------
        ctx, page, js_errors = new_page(br, IPHONE_UA, dict(width=390, height=844))
        ctx.route(re.compile(r'.*/images/brand/logonormal\.jpg'), lambda r: r.fulfill(status=200, headers={'content-type': 'text/html'}, body='<!doctype html><html></html>'))  # como Cloudflare con un archivo inexistente
        login(page); page.goto(f'http://127.0.0.1:{PORT}/comprobantes'); page.wait_for_selector('li:has-text("#13")', timeout=10000)
        try:
            page.wait_for_function("document.querySelector('li a[aria-disabled=\"true\"]') === null", timeout=8000)
            check(True, 'Logo faltante: «Ticket» NO se queda bloqueado en «Preparando…»')
        except Exception:
            check(False, 'Logo faltante: «Ticket» NO se queda bloqueado en «Preparando…»')
        page.locator('li:has-text("#13") a:has-text("Ticket")').tap(); time.sleep(0.5)
        jobs = page.evaluate('window.__jobs')
        check(len(jobs) == 1, 'Logo faltante: igual se envía el ticket a BR RawPrinter')
        if jobs:
            _, d = decode_url(jobs[0]); _, ev, _ = run_escpos(d)
            check(len([e for e in ev if e[0] == 'raster']) > 0 and 'S/ 96.00' in ''.join(e[1] for e in ev if e[0] == 'text'), 'Logo faltante: sale con el logo que sí existe (PHYSIX) y con todos los datos de la venta')
        check(page.locator('text=sin algún logo').count() >= 1, 'Logo faltante: avisa con un mensaje que falta una imagen')
        ctx.close()

        # ---------------- iPadOS en «sitio de escritorio» (UA de Mac con pantalla táctil) ----------------
        ctx, page, js_errors = new_page(br, IPADOS_DESKTOP_UA, dict(width=1366, height=1024), touch_platform='MacIntel')
        ctx.add_init_script("Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 })")
        login(page)
        page.goto(f'http://127.0.0.1:{PORT}/comprobantes')
        page.wait_for_selector('li:has-text("#13")', timeout=10000)
        check(page.locator('li:has-text("#13") a:has-text("Ticket")').count() == 1, 'iPadOS (modo escritorio): también se detecta como iOS y usa BR RawPrinter')
        ctx.close()

        # ---------------- PC (no iOS): sigue usando el diálogo de impresión del navegador ----------------
        ctx = br.new_context(viewport=dict(width=1366, height=800)); ctx.route(re.compile(r'http://127\.0\.0\.1:54321/.*'), handler)
        ctx.add_init_script('window.print = () => { window.__printed = (window.__printed || 0) + 1 }'); ctx.add_init_script(CAPTURE)
        page = ctx.new_page(); login(page)
        page.goto(f'http://127.0.0.1:{PORT}/comprobantes'); page.wait_for_selector('li:has-text("#13")', timeout=10000)
        page.locator('li:has-text("#13") button:has-text("Ticket")').click()
        page.wait_for_function('window.__printed >= 1', timeout=5000)
        check(page.evaluate('window.__jobs.length') == 0, 'PC: «Ticket» imprime con el navegador y NO abre BR RawPrinter')
        ctx.close(); br.close()
finally:
    open(cfg, 'w').write(original_cfg)
    try: os.killpg(os.getpgid(srv.pid), signal.SIGTERM)
    except Exception: pass

print(f'\n{"TODO OK" if not errors else str(len(errors)) + " FALLO(S)"}')
sys.exit(1 if errors else 0)
