"""Real nginx with disposable mock portal upstreams. Does not contact GreenPlus DB."""
import http.client
import http.server
import json
import pathlib
import shutil
import socket
import subprocess
import tempfile
import threading
import time

ROOT = pathlib.Path(__file__).resolve().parents[2]
NGINX = shutil.which('nginx')
if not NGINX:
    raise SystemExit('BLOCKED: nginx executable is unavailable')


def handler(app):
    class Portal(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            body = json.dumps({'portal': app, 'path': self.path, 'host': self.headers.get('Host')}).encode()
            self.send_response(200)
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_):
            pass
    return Portal


servers = {app: http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler(app))
           for app in ('admin', 'manager', 'shipper', 'client')}
for srv in servers.values():
    threading.Thread(target=srv.serve_forever, daemon=True).start()

with socket.socket() as listener:
    listener.bind(('127.0.0.1', 0))
    port = listener.getsockname()[1]


def request(host, path):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=3)
    try:
        conn.request('GET', path, headers={'Host': host})
        res = conn.getresponse()
        return res.status, res.read()
    finally:
        conn.close()


try:
    with tempfile.TemporaryDirectory(prefix='gp-nginx-') as temp:
        config = (ROOT / 'nginx/nginx.conf').read_text()
        for app, internal in [('admin', 3000), ('manager', 3001), ('shipper', 3002), ('client', 3003)]:
            config = config.replace(f'web-{app}:{internal}', f'127.0.0.1:{servers[app].server_port}')
        config = config.replace('listen 80', f'listen 127.0.0.1:{port}')
        path = pathlib.Path(temp, 'nginx.conf')
        path.write_text('worker_processes 1;\npid nginx.pid;\nerror_log stderr;\nevents {}\nhttp { access_log off; client_body_temp_path client; proxy_temp_path proxy; fastcgi_temp_path fastcgi; uwsgi_temp_path uwsgi; scgi_temp_path scgi;\n' + config + '\n}')
        args = [NGINX, '-p', temp+'/', '-c', str(path)]
        subprocess.run(args + ['-t'], check=True, timeout=10)
        proc = subprocess.Popen(args + ['-g', 'daemon off;'], stdout=subprocess.DEVNULL)
        try:
            for _ in range(50):
                try:
                    if request('localhost', '/health')[0] == 200:
                        break
                except OSError:
                    time.sleep(.1)
            else:
                raise RuntimeError('nginx failed to start')
            count = 0
            for app in servers:
                host = f'{app}.localhost:{port}'
                for url in ['/login', '/api/ready', '/api/auth/me?test=1', '/_next/static/probe.js']:
                    status, body = request(host, url)
                    assert status == 200 and json.loads(body) == {'portal': app, 'path': url, 'host': host}, (host, url, status, body)
                    count += 1
                assert request(host, '/health')[0] == 200
                count += 1
            assert request('other.test', '/api/ready')[0] == 421
            assert json.loads(request('localhost', '/api/ready')[1])['portal'] == 'client'
            count += 2
            print(f'PASS: {count}/{count} actual nginx HTTP routing assertions; MOCK portal upstreams only.')
        finally:
            proc.terminate()
            proc.wait(timeout=10)
finally:
    for srv in servers.values():
        srv.shutdown()
        srv.server_close()
