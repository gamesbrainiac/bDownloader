// The servers that docker/app/run needs beside the fake host:
//   8000  the files of /www; /log has one line for each request to any of these servers, and /headers all that came with them. /changing.bin is sent slowly,
//         until /change puts another file of the same size there and ends the connections that still send the first
//   443   with the certificate in /tls: sample.test, the site of the sample plugin; cdn.test, which
//         has its file; and api.github.com
//   3128  an HTTP proxy for the user "ann" with the password "proxy-pass"
const fs = require("fs");
const http = require("http");
const https = require("https");
const net = require("net");
const path = require("path");

const log = [];
// Each header of each request that is not the test's own, as it came: /headers has one line for each.
const headers = [];
const keep = (request) => {
    headers.push(`address ${request.url}`);
    for (let i = 0; i < request.rawHeaders.length; i += 2) headers.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}`);
};
const LOGIN = `Basic ${Buffer.from("ann:proxy-pass").toString("base64")}`;

// Every 8 bytes name their version and their place, so that no part of one can pass for a part of the other.
const CHANGING_BYTES = 4_000_000;
const version = (letter) => Buffer.from(Array.from({ length: CHANGING_BYTES / 8 }, (_, i) => letter + String(i).padStart(7, "0")).join(""));
const changing = { now: "A", A: version("A"), B: version("B"), sending: new Set() };

function sendChanging(request, response) {
    const tag = `"${changing.now}"`;
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
    const whole = !range || (request.headers["if-range"] ?? tag) !== tag;
    const from = whole ? 0 : Number(range[1]);
    const to = whole || !range[2] ? CHANGING_BYTES - 1 : Math.min(Number(range[2]), CHANGING_BYTES - 1);
    const headers = { "Content-Type": "application/octet-stream", "Accept-Ranges": "bytes", "Content-Length": to + 1 - from, ETag: tag };
    if (!whole) headers["Content-Range"] = `bytes ${from}-${to}/${CHANGING_BYTES}`;
    response.writeHead(whole ? 200 : 206, headers);
    if (request.method === "HEAD") return response.end();
    const body = changing[changing.now].subarray(from, to + 1);
    if (changing.now === "B") return response.end(body);
    let sent = 0;
    const timer = setInterval(() => {
        response.write(body.subarray(sent, (sent += 20_000)));
        if (sent >= body.length) response.end();
    }, 200);
    changing.sending.add(response);
    response.on("close", () => {
        clearInterval(timer);
        changing.sending.delete(response);
    });
}

http.createServer((request, response) => {
    if (request.url === "/change") {
        changing.now = "B";
        for (const one of changing.sending) one.destroy();
        return response.end(require("crypto").createHash("sha256").update(changing.B).digest("hex"));
    }
    if (request.url === "/log") return response.end(`${log.join("\n")}\n`);
    if (request.url === "/headers") return response.end(`${headers.join("\n")}\n`);
    keep(request);
    if (request.url === "/changing.bin") {
        log.push(`files ${request.url} ${changing.now}`);
        return sendChanging(request, response);
    }
    log.push(`files ${request.url}`);
    fs.readFile(path.join("/www", path.basename(request.url)), (error, data) => {
        response.writeHead(error ? 404 : 200, { "Content-Type": "application/octet-stream" });
        response.end(data);
    });
}).listen(8000);

https
    .createServer({ key: fs.readFileSync("/tls/key.pem"), cert: fs.readFileSync("/tls/cert.pem") }, (request, response) => {
        const host = request.headers.host;
        keep(request);
        log.push(`${host} ${request.method} ${request.url}`);
        if (host === "api.github.com") {
            response.writeHead(200, { "Content-Type": "application/json" });
            return response.end('{"tag_name":"v9.0.0","html_url":"https://other.test/"}');
        }
        // Only the plugin makes the file out of this page: the address of the file is in no link, and on another host.
        if (host === "sample.test" && request.url === "/page/1") {
            response.writeHead(302, { Location: "https://cdn.test/hidden/plugin.bin" });
            return response.end();
        }
        if (host === "cdn.test" && request.url === "/hidden/plugin.bin") {
            const body = Buffer.alloc(1000, "p");
            response.writeHead(200, {
                "Content-Type": "application/octet-stream",
                "Content-Length": body.length,
                "Content-Disposition": 'attachment; filename="plugin.bin"',
            });
            return response.end(request.method === "HEAD" ? undefined : body);
        }
        response.writeHead(404);
        response.end();
    })
    .listen(443);

const refused = (request) => {
    const ok = request.headers["proxy-authorization"] === LOGIN;
    log.push(`proxy ${ok ? "ann" : "nobody"} ${request.method} ${request.url}`);
    return !ok;
};
const proxy = http.createServer((request, response) => {
    if (refused(request)) {
        response.writeHead(407, { "Proxy-Authenticate": "Basic realm=proxy" });
        return response.end();
    }
    const to = new URL(request.url);
    const headers = { ...request.headers };
    delete headers["proxy-authorization"];
    const on = http.request(to, { method: request.method, headers, agent: false }, (answer) => {
        response.writeHead(answer.statusCode, answer.headers);
        answer.pipe(response);
    });
    on.on("error", () => response.destroy());
    request.pipe(on);
});
proxy.on("connect", (request, client, first) => {
    client.on("error", () => {});
    if (refused(request)) return client.end("HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm=proxy\r\n\r\n");
    const [host, port] = request.url.split(":");
    const on = net.connect(port, host, () => {
        client.write("HTTP/1.1 200 Connection established\r\n\r\n");
        on.write(first);
        client.pipe(on).pipe(client);
    });
    on.on("error", () => client.destroy());
});
proxy.listen(3128);
