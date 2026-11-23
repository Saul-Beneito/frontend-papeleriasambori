import { HttpInterceptorFn } from '@angular/common/http';

export const API_URL = 'http://localhost:8080';

/**
 * Envía la cookie de sesión (HttpOnly) en todas las llamadas a la API.
 * El navegador la guarda y la manda solo; JavaScript nunca puede leerla.
 */
export const credentialsInterceptor: HttpInterceptorFn = (req, next) =>
  next(req.url.startsWith(API_URL) ? req.clone({ withCredentials: true }) : req);
