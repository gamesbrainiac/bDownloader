"""Throwaway CA, TLS servers, an HTTP proxy and a SOCKS5 proxy, all on 127.0.0.1.
Usage: server.py DIR. Writes ca.pem, other.pem and ports.env to DIR, then serves until killed."""
import datetime, json, os, select, socket, socketserver, ssl, struct, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

out = sys.argv[1]
NOW = datetime.datetime.now(datetime.timezone.utc)
DAY = datetime.timedelta(days=1)
SIZE = 64 * 1024 * 1024
BLOCK = bytes(i % 251 for i in range(251 * 4096))
sent = 0            # body bytes accepted by the kernel for the last /file
seen = []           # what the proxies were asked for
silent = 0          # requests for /silent

def name(cn): return x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, cn)])
def pem(x): return x.public_bytes(serialization.Encoding.PEM)
def write(file, data):
    with open(os.path.join(out, file), "wb") as f: f.write(data)

def make_ca(cn):
    key = ec.generate_private_key(ec.SECP256R1())
    cert = (x509.CertificateBuilder().subject_name(name(cn)).issuer_name(name(cn)).public_key(key.public_key())
        .serial_number(x509.random_serial_number()).not_valid_before(NOW - 30 * DAY).not_valid_after(NOW + DAY)
        .add_extension(x509.BasicConstraints(True, None), True).sign(key, hashes.SHA256()))
    return key, cert

def leaf(ca, file, host, until):
    key = ec.generate_private_key(ec.SECP256R1())
    cert = (x509.CertificateBuilder().subject_name(name(host)).issuer_name(ca[1].subject).public_key(key.public_key())
        .serial_number(x509.random_serial_number()).not_valid_before(NOW - 20 * DAY).not_valid_after(until)
        .add_extension(x509.SubjectAlternativeName([x509.DNSName(host)]), False).sign(ca[0], hashes.SHA256()))
    write(file, pem(cert) + key.private_bytes(serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))

class Files(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def do_GET(self):
        global sent, silent
        if self.path.startswith("http://"): self.path = "/" + self.path.split("/", 3)[3]
        if self.path == "/stats":
            body = json.dumps({"silent": silent, "sent": sent, "seen": seen}).encode()
            self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers()
            self.wfile.write(body); return
        if self.path == "/redirect":
            self.send_response(302); self.send_header("Location", "https://elsewhere.test/file")
            self.send_header("Content-Length", "0"); self.end_headers(); return
        if self.path == "/silent":      # accepts the request, never answers
            silent += 1
            time.sleep(60); return
        lo, hi = 0, SIZE - 1
        if self.headers["Range"]:
            a, b = self.headers["Range"].removeprefix("bytes=").split("-")
            lo, hi = int(a), int(b or hi)
            self.send_response(206); self.send_header("Content-Range", f"bytes {lo}-{hi}/{SIZE}")
        else: self.send_response(200)
        self.send_header("ETag", '"v1"'); self.send_header("X-Tls", getattr(self.connection, "version", lambda: "none")())
        self.send_header("Content-Length", str(hi - lo + 1)); self.end_headers()
        sent = 0
        while lo <= hi:
            at = lo % 251
            part = BLOCK[at:at + min(16384, hi - lo + 1)]
            self.connection.sendall(part); lo += len(part); sent += len(part)

class Server(ThreadingHTTPServer):
    daemon_threads = True
    def handle_error(self, *a): pass
    def get_request(self):
        conn, addr = self.socket.accept()
        if self.ctx:                    # handshake in the worker thread
            conn = self.ctx.wrap_socket(conn, server_side=True, do_handshake_on_connect=False)
        return conn, addr

ports = {}
def serve(label, cert=None, version=None):
    s = Server(("127.0.0.1", 0), Files)
    s.ctx = None
    if cert:
        s.ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        if version == ssl.TLSVersion.TLSv1_1: s.ctx.set_ciphers("ALL:@SECLEVEL=0")
        s.ctx.minimum_version = ssl.TLSVersion.TLSv1
        s.ctx.maximum_version = version or ssl.TLSVersion.TLSv1_2
        s.ctx.load_cert_chain(os.path.join(out, cert))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    ports[label] = s.server_address[1]

def resolve(host): return "127.0.0.1"   # the proxy, not the client, knows every name
def splice(a, b):
    while True:
        for s in select.select([a, b], [], [])[0]:
            data = s.recv(65536)
            if not data: return
            (b if s is a else a).sendall(data)

class HttpProxy(socketserver.BaseRequestHandler):
    def handle(self):
        head = b""
        while b"\r\n\r\n" not in head:
            more = self.request.recv(4096)
            if not more: return
            head += more
        line = head.split(b"\r\n")[0].decode()
        seen.append("http " + line)
        if b"Proxy-Authorization: Basic dTpw\r\n" not in head:     # u:p
            self.request.sendall(b"HTTP/1.1 407 No\r\nProxy-Authenticate: Basic realm=x\r\nContent-Length: 0\r\n\r\n"); return
        host, port = line.split()[1].rsplit(":", 1)
        up = socket.create_connection((resolve(host), int(port)))
        self.request.sendall(b"HTTP/1.1 200 Connected\r\nX-Proxy: yes\r\n\r\n")
        splice(self.request, up)

class Socks(socketserver.StreamRequestHandler):
    rbufsize = 0
    def handle(self):
        _, n = self.rfile.read(2); self.rfile.read(n); self.request.sendall(b"\x05\x00")
        _, _, _, kind = self.rfile.read(4)
        host = self.rfile.read(self.rfile.read(1)[0]).decode() if kind == 3 else socket.inet_ntoa(self.rfile.read(4))
        port, = struct.unpack(">H", self.rfile.read(2))
        seen.append(f"socks type={kind} {host}:{port}")
        up = socket.create_connection((resolve(host), port))
        self.request.sendall(b"\x05\x00\x00\x01\0\0\0\0\0\0")
        splice(self.request, up)

def proxy(label, handler):
    s = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    s.daemon_threads = True; s.handle_error = lambda *a: None
    threading.Thread(target=s.serve_forever, daemon=True).start()
    ports[label] = s.server_address[1]

good, other = make_ca("Spike CA"), make_ca("Other CA")
write("ca.pem", pem(good[1]))
leaf(good, "ok.pem", "localhost", NOW + DAY)
leaf(good, "expired.pem", "localhost", NOW - DAY)
leaf(good, "name.pem", "wrong.test", NOW + DAY)
leaf(good, "far.pem", "far.test", NOW + DAY)      # only the proxies can resolve this
leaf(other, "other.pem", "localhost", NOW + DAY)
for label in ("ok", "expired", "name", "far", "other"): serve(label, label + ".pem")
serve("old", "ok.pem", ssl.TLSVersion.TLSv1_1)
serve("plain")
proxy("http", HttpProxy)
proxy("socks", Socks)
write("ports.env", "".join(f"{k}={v}\n" for k, v in ports.items()).encode())
threading.Event().wait()
