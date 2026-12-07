import { createServer } from 'node:http';

// The MiniCamp worker owns the production HTTP listener (/livez, /readyz and
// the private control portal). Do not start a second server on Render's PORT:
// importing minicamp-worker.ts starts that listener itself.
if (process.env.MLG_RUNTIME_DISABLED === 'true') {
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');

    if (req.url === '/livez') {
      res.writeHead(200);
      res.end(JSON.stringify({ status: 'ALIVE', mode: 'disabled' }));
      return;
    }

    res.writeHead(503);
    res.end(JSON.stringify({
      status: 'DISABLED',
      reason: 'Runtime intentionally disabled',
    }));
  });

  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(JSON.stringify({
      event: 'RUNTIME_DISABLED',
      port,
      at: new Date().toISOString(),
    }));
  });

  const stop = () => server.close(() => process.exit(0));
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
} else {
  // The imported worker starts its own HTTP listener and owns its shutdown
  // lifecycle. This entrypoint must not bind PORT in the active runtime path.
  await import('./minicamp-worker.ts');
}
