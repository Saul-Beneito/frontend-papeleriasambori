import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { join } from 'node:path';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
app.disable('x-powered-by'); // no decir qué servidor es

/**
 * Cabeceras de seguridad en todas las respuestas: el navegador no adivina tipos de archivo,
 * otras webs no pueden meter esta en un marco (clickjacking), no se manda la dirección completa
 * a otras webs y, en la nube (HTTPS), se obliga a usar siempre HTTPS.
 */
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
  next();
});
const angularApp = new AngularNodeAppEngine();

/**
 * Reenvía /api al backend (BACKEND_URL). Así el navegador solo habla con esta web: la cookie de
 * sesión es de la misma dirección y no hace falta CORS. Se pasa la IP del cliente con una clave
 * compartida (PROXY_SECRETO) para que el límite de intentos del backend siga funcionando.
 */
const backendUrl = new URL(process.env['BACKEND_URL'] || 'http://localhost:8080');
const proxySecret = process.env['PROXY_SECRETO'] || '';

// Cabeceras de la conexión entre dos puntos: no se reenvían.
const HOP_BY_HOP = [
  'connection',
  'keep-alive',
  'proxy-authorization',
  'proxy-authenticate',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
];

app.use('/api', (req, res) => {
  // Solo la ruta y la consulta. Si alguien manda una dirección completa («GET http://otro/api/...»),
  // la petición no sale nunca hacia otro servidor (ni con la clave del proxy).
  const { pathname, search } = new URL(req.originalUrl, 'http://web.invalid');
  const target = new URL(pathname + search, backendUrl.origin);
  if (!pathname.startsWith('/api/') || target.origin !== backendUrl.origin) {
    res.status(404).end();
    return;
  }
  const headers: Record<string, string | string[] | undefined> = {
    ...req.headers,
    host: target.host,
  };
  for (const name of [...HOP_BY_HOP, 'origin', 'x-proxy-secreto', 'x-cliente-ip']) {
    delete headers[name]; // origin: para el navegador es la misma web
  }
  // Google añade al final la IP real; las anteriores las puede poner cualquiera.
  const forwarded = String(req.headers['x-forwarded-for'] ?? '')
    .split(',')
    .pop()
    ?.trim();
  if (proxySecret) {
    headers['x-proxy-secreto'] = proxySecret;
    headers['x-cliente-ip'] = forwarded || req.socket.remoteAddress || '';
  }
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest;
  const upstream = send(target, { method: req.method, headers }, (answer) => {
    const answerHeaders = { ...answer.headers };
    for (const name of HOP_BY_HOP) {
      delete answerHeaders[name];
    }
    res.writeHead(answer.statusCode ?? 502, answerHeaders);
    answer.pipe(res);
  });
  upstream.on('error', () => {
    if (!res.headersSent) {
      res.status(502).type('text/plain').send('No se ha podido conectar con la tienda.');
    } else {
      res.end();
    }
  });
  req.pipe(upstream);
});

/**
 * Example Express Rest API endpoints can be defined here.
 * Uncomment and define endpoints as necessary.
 *
 * Example:
 * ```ts
 * app.get('/api/{*splat}', (req, res) => {
 *   // Handle API request
 * });
 * ```
 */

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
    .catch(next);
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
