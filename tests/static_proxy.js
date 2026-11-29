// Test helper: serves ./web and proxies /api/* to the sidecar on :8000 (same as nginx.conf).
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..", "web");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
http.createServer((req, res) => {
  if (req.url.startsWith("/api/")) {
    const p = http.request({ host: "127.0.0.1", port: 8000, path: req.url.slice(4), method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    p.on("error", () => { res.writeHead(502); res.end("sidecar down"); });
    return req.pipe(p);
  }
  let f = path.join(root, req.url.split("?")[0]);
  if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream" }); res.end(d); });
}).listen(process.env.PORT || 8080, () => console.log("up"));
