import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Subject, catchError, throwError } from 'rxjs';

export const API_URL = 'http://localhost:8080';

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
  if (!req.url.startsWith(API_URL)) {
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
    })
  );
};
