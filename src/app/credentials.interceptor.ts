import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Subject, catchError, throwError } from 'rxjs';

/**
 * Dirección del backend. Con `ng serve` (puerto 4200) es el backend local. En la web publicada es
 * la misma dirección que la página: su servidor reenvía /api al backend (ver src/server.ts), así la
 * cookie de sesión es de la propia web y los navegadores no la bloquean.
 */
export const API_URL = globalThis.location?.port === '4200' ? 'http://localhost:8080' : '';

/** Avisa a la aplicación de que el servidor ya no reconoce la sesión (401). */
@Injectable({ providedIn: 'root' })
export class SessionExpired {
  readonly detected = new Subject<void>();
}

/**
 * Envía la cookie de sesión (HttpOnly) en todas las llamadas a la API.
 * El navegador la guarda y la manda solo; JavaScript nunca puede leerla.
 */
export const credentialsInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(`${API_URL}/api/`)) {
    return next(req);
  }
  const sessionExpired = inject(SessionExpired);
  // En el login un 401 es una contraseña incorrecta, no una sesión caducada.
  const isLogin = req.url.endsWith('/usuarios/login');
  return next(req.clone({ withCredentials: true })).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && !isLogin) {
        sessionExpired.detected.next();
      }
      return throwError(() => error);
    }),
  );
};
