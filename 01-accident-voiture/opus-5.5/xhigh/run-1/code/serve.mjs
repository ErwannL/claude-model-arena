// Minimal static server for the web/ folder (ES modules need http://).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const TYPES = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.json':'application/json', '.css':'text/css' };
export function serve(root, port = 0) {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (!p.startsWith(root)) { rsp.writeHead(403); return rsp.end(); }
      fs.readFile(fs.existsSync(p) && fs.statSync(p).isDirectory() ? path.join(p, 'index.html') : p, (err, buf) => {
        if (err) { rsp.writeHead(404); return rsp.end(); }
        rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
        rsp.end(buf);
      });
    });
    srv.listen(port, '127.0.0.1', () => res(srv));
  });
}

// node serve.mjs  →  ouvre http://127.0.0.1:8080 pour voir le film en temps réel, avec le son
if (import.meta.url === `file://${process.argv[1]}`) {
  const srv = await serve(path.resolve(path.dirname(new URL(import.meta.url).pathname), 'web'), +(process.env.PORT || 8080));
  console.log(`http://127.0.0.1:${srv.address().port}/  (cliquer pour lancer)`);
}
