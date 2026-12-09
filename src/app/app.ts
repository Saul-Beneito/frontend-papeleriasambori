import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, WritableSignal, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import { API_URL, SessionExpired } from './credentials.interceptor';
import { PLATFORM_ID } from '@angular/core';
import { Subscription, firstValueFrom } from 'rxjs';

interface Producto {
  idProducto: number;
  nombre: string;
  descripcion?: string;
  precio: number;
  categoria: string;
  autor?: string;
  isbn?: string;
}

interface LibroCatalogo {
  isbn: string;
  titulo: string;
  precio: number;
  idioma: string;
  imagenUrl?: string;
  autor?: string;
  editorial?: string;
  coleccion?: string;
  anio?: number;
}

interface PaginaCatalogo {
  libros: LibroCatalogo[];
  pagina: number;
  totalPaginas: number;
  total: number;
  hayMas: boolean;
}

const IDIOMAS: Record<string, string> = {
  es: 'Español',
  en: 'Inglés',
  fr: 'Francés',
  de: 'Alemán',
  it: 'Italiano',
  otro: 'Otros idiomas',
};

const PRECIOS: Record<string, [number | null, number | null]> = {
  '': [null, null],
  'hasta-10': [null, 10],
  '10-20': [10, 20],
  '20-30': [20, 30],
  'mas-30': [30, null],
};

interface Usuario {
  idUsuario: number;
  nombre: string;
  email: string;
  rol: string;
  bloqueado: boolean;
}

interface Pedido {
  idPedido: number;
  idCliente: number;
  tipoPedido: string;
  detallesPedido: string;
  montoTotal: number;
  estado: string;
  fecha: string;
  archivoDisponible?: boolean;
}

interface DetallesPedido {
  notas?: string;
  titulo?: string;
  autor?: string;
  isbn?: string;
  tipoFotocopia?: string;
  paginasSeleccionadas?: string;
  hojasImpresion?: number;
  diapositivasPorPagina?: number;
  tamanoPapel?: string;
  gramaje?: string;
  caras?: string;
  plastificado?: boolean;
  numeroPaginas?: number;
  numeroCopias?: number;
  nombreArchivo?: string;
  observaciones?: string;
  tamano?: string;
  tipoImpresion?: string;
  acabado?: string;
}

interface PhotoOption {
  value: string;
  label: string;
  price: number;
}

interface RegistroCliente {
  nombre: string;
  email: string;
  password: string;
}

interface CuentaData {
  nombre: string;
  email: string;
  password: string;
  passwordActual: string;
}

const CUENTA_VACIA: CuentaData = { nombre: '', email: '', password: '', passwordActual: '' };
const LIBRO_VACIO = { nombre: '', autor: '', isbn: '', descripcion: '', precio: 0 };

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Pantallas de la aplicación. Solo hay una visible a la vez. */
type Pagina =
  'inicio' | 'libros' | 'fotocopias' | 'fotos' | 'pedidos' | 'cuenta' | 'login' | 'admin';

const API = `${API_URL}/api`;

/** Máximo por archivo; el servidor rechaza los que lo superan. */
const MAX_FILE_MB = 30;

/** Cada cuánto busca pedidos nuevos el panel. */
const ADMIN_REFRESH_MS = 30_000;

/** Estados en los que el pedido está terminado y listo para recoger o entregado. */
const ESTADOS_ACABADOS = ['LISTO', 'ACABADO', 'TERMINADO', 'ENTREGADO'];

@Component({
  imports: [DatePipe, DecimalPipe, NgTemplateOutlet],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App implements OnDestroy {
  // Cookie antigua que guardaba el id del usuario en claro; ya no se usa y se borra al arrancar.
  private readonly legacyAuthCookieName = 'sambori-auth-user';
  private readonly http = inject(HttpClient);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly sessionExpired = inject(SessionExpired);
  private sessionExpiredSubscription?: Subscription;
  private adminRefreshTimer?: number;
  /** Se está abriendo la pantalla de la dirección actual (al cargar o al pulsar atrás). */
  private followingUrl = false;
  /** Pantalla a la que ir después de iniciar sesión. */
  private returnTo: Pagina = 'inicio';
  private readonly handlePopState = (): void => this.openFromUrl();
  private heroCarouselTimer?: number;
  private deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
  private readonly handleBeforeInstallPrompt = (event: Event): void => {
    event.preventDefault();
    this.deferredInstallPrompt = event as BeforeInstallPromptEvent;
  };
  private readonly handleAppInstalled = (): void => {
    this.deferredInstallPrompt = null;
    this.installButtonVisible.set(false);
  };
  protected readonly heroSlide = signal(0);
  protected readonly heroImages = ['/tienda-2.jpg', '/tienda-3.jpg', '/tienda-1.jpg'];
  protected readonly page = signal<Pagina>('inicio');
  protected readonly isRegistering = signal(false);
  protected readonly isUnauthenticatedOrderModalOpen = signal(false);
  protected readonly pedidos = signal<Pedido[]>([]);
  protected readonly customerOrders = computed(() =>
    this.pedidos().filter((pedido) => pedido.estado.toUpperCase() !== 'CANCELADO'),
  );
  /** Lo que el cliente tiene por pagar: sus pedidos sin cancelar ni entregar. */
  protected readonly cartTotal = computed(() =>
    this.customerOrders()
      .filter((pedido) => pedido.estado.toUpperCase() !== 'ENTREGADO')
      .reduce((total, pedido) => total + pedido.montoTotal, 0),
  );
  protected readonly hasCustomerOrders = computed(() => this.customerOrders().length > 0);
  protected readonly userNames = signal<Record<number, string>>({});
  protected readonly adminTab = signal<'books' | 'pending' | 'completed' | 'users' | 'blocked'>(
    'pending',
  );
  protected readonly usuarios = signal<Usuario[]>([]);
  protected readonly blockedUsers = computed(() =>
    this.usuarios().filter((usuario) => usuario.bloqueado),
  );
  protected readonly orderSearch = signal('');
  /** Pedidos que han entrado con el panel abierto. */
  protected readonly newOrders = signal(0);
  protected readonly adminBooks = signal<Producto[]>([]);
  /** Libro que se está editando; si no hay ninguno, el formulario añade uno nuevo. */
  protected readonly editingBook = signal<Producto | null>(null);
  protected readonly pendingOrders = computed(() =>
    this.pedidos().filter((pedido) => !ESTADOS_ACABADOS.includes(pedido.estado.toUpperCase())),
  );
  protected readonly completedOrders = computed(() =>
    this.pedidos().filter((pedido) => ESTADOS_ACABADOS.includes(pedido.estado.toUpperCase())),
  );
  protected readonly visibleOrders = computed(() => {
    const orders = this.adminTab() === 'pending' ? this.pendingOrders() : this.completedOrders();
    const search = this.orderSearch().trim().toLocaleLowerCase();
    if (!search) {
      return orders;
    }
    return orders.filter((pedido) =>
      this.customerName(pedido).toLocaleLowerCase().includes(search),
    );
  });
  protected readonly loggedUser = signal<Usuario | null>(null);
  protected readonly loginIdentifier = signal('');
  protected readonly loginPassword = signal('');
  protected readonly loginError = signal('');
  protected readonly registering = signal(false);
  protected readonly registerError = signal('');
  protected readonly registerMessage = signal('');
  protected readonly emailVerificationCode = signal('');
  protected readonly pendingVerificationEmail = signal('');
  protected readonly registerData = signal<RegistroCliente>({
    nombre: '',
    email: '',
    password: '',
  });
  protected readonly adminMessage = signal('');
  protected readonly adminError = signal('');
  protected readonly newBook = signal(LIBRO_VACIO);
  protected readonly savingBook = signal(false);
  protected readonly searchTerm = signal('');
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly requestMessage = signal('');
  /** Texto del botón de los libros que se están pidiendo; mientras lo hay, el botón está bloqueado. */
  protected readonly requestedBooks = signal<Record<string, string>>({});
  /** Catálogo de la distribuidora, de 20 en 20. */
  protected readonly catalog = signal<PaginaCatalogo | null>(null);
  protected readonly catalogLanguage = signal('es');
  protected readonly catalogPrice = signal('');
  protected readonly catalogOrder = signal('titulo');
  protected readonly languages = Object.entries(IDIOMAS);
  protected readonly priceOptions = [
    ['', 'Cualquiera'],
    ['hasta-10', 'Hasta 10 €'],
    ['10-20', 'De 10 a 20 €'],
    ['20-30', 'De 20 a 30 €'],
    ['mas-30', 'Más de 30 €'],
  ];
  protected readonly catalogPages = computed(() => {
    const catalog = this.catalog();
    if (!catalog || catalog.totalPaginas <= 1) {
      return [];
    }
    const { pagina, totalPaginas } = catalog;
    // la última página no se muestra: con millones de libros no sirve de nada
    const pages = new Set([1, pagina - 1, pagina, pagina + 1]);
    const sorted = [...pages]
      .filter((page) => page >= 1 && page <= totalPaginas)
      .sort((a, b) => a - b);
    // null = hueco «…» entre números no seguidos
    return sorted.flatMap((page, i) => (i > 0 && page - sorted[i - 1] > 1 ? [null, page] : [page]));
  });
  protected readonly cartError = signal('');
  protected readonly cartLoading = signal(false);
  protected readonly accountData = signal<CuentaData>(CUENTA_VACIA);
  protected readonly accountError = signal('');
  protected readonly accountMessage = signal('');
  protected readonly installButtonVisible = signal(false);

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      this.heroCarouselTimer = window.setInterval(() => this.nextHeroSlide(), 5000);
      window.addEventListener('beforeinstallprompt', this.handleBeforeInstallPrompt);
      window.addEventListener('appinstalled', this.handleAppInstalled);
      // matchMedia falta en algunos navegadores antiguos y en el entorno de pruebas.
      this.installButtonVisible.set(!window.matchMedia?.('(display-mode: standalone)').matches);
      window.addEventListener('popstate', this.handlePopState);
      this.adminRefreshTimer = window.setInterval(
        () => this.refreshAdminOrders(),
        ADMIN_REFRESH_MS,
      );
      this.sessionExpiredSubscription = this.sessionExpired.detected.subscribe(() =>
        this.handleSessionExpired(),
      );
      this.restoreAuthenticatedUser();
    }
  }

  ngOnDestroy(): void {
    if (this.heroCarouselTimer !== undefined) {
      window.clearInterval(this.heroCarouselTimer);
    }
    this.sessionExpiredSubscription?.unsubscribe();
    if (isPlatformBrowser(this.platformId)) {
      window.clearInterval(this.adminRefreshTimer);
      window.removeEventListener('popstate', this.handlePopState);
      window.removeEventListener('beforeinstallprompt', this.handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', this.handleAppInstalled);
    }
  }

  protected async installPwa(): Promise<void> {
    // index.html guarda el aviso de instalación si llegó antes de que arrancara Angular.
    const avisoTemprano = (window as { __avisoInstalar?: BeforeInstallPromptEvent })
      .__avisoInstalar;
    const installPrompt = this.deferredInstallPrompt ?? avisoTemprano ?? null;
    if (!installPrompt) {
      window.alert(this.instruccionesInstalar());
      return;
    }

    this.deferredInstallPrompt = null;
    delete (window as { __avisoInstalar?: BeforeInstallPromptEvent }).__avisoInstalar;
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch (error) {
      this.deferredInstallPrompt = installPrompt;
      console.error('No se pudo abrir el diálogo de instalación de la PWA.', error);
    }
  }

  /** Pasos a mano para los navegadores que no instalan con un botón (iPhone, Firefox...). */
  private instruccionesInstalar(): string {
    const agente = navigator.userAgent;
    if (
      /iPhone|iPad|iPod/.test(agente) ||
      (/Macintosh/.test(agente) && navigator.maxTouchPoints > 1)
    ) {
      return (
        'Para instalar la aplicación en el iPhone o iPad:\n\n' +
        '1. Pulsa el botón Compartir (el cuadrado con una flecha hacia arriba), abajo en Safari.\n' +
        '2. Elige «Añadir a pantalla de inicio».\n' +
        '3. Pulsa «Añadir».'
      );
    }
    if (/Firefox/.test(agente)) {
      return 'Firefox no instala aplicaciones web. Abre esta página con Chrome o Edge y pulsa de nuevo «Instalar».';
    }
    return (
      'Si ya tienes la aplicación instalada, búscala entre tus aplicaciones.\n\n' +
      'Si no, abre el menú del navegador (los tres puntos ⋮) y elige «Instalar aplicación» o «Añadir a pantalla de inicio».'
    );
  }

  protected nextHeroSlide(): void {
    this.heroSlide.update((slide) => (slide + 1) % this.heroImages.length);
  }

  protected openBooks(): void {
    this.requestMessage.set('');
    this.showPage('libros');
    setTimeout(() => this.searchBooks());
  }

  /** Cambia de pantalla y de dirección (#libros, #pedidos...), para que funcione el botón atrás. */
  private showPage(page: Pagina): void {
    this.page.set(page);
    this.isUnauthenticatedOrderModalOpen.set(false);
    const url = window.location.pathname + (page === 'inicio' ? '' : `#${page}`);
    if (url === window.location.pathname + window.location.hash) {
      return;
    }
    if (this.followingUrl) {
      window.history.replaceState(null, '', url);
    } else {
      window.history.pushState(null, '', url);
      window.scrollTo(0, 0);
    }
  }

  /** Abre la pantalla que indica la dirección; las privadas comprueban si hay sesión. */
  private openFromUrl(): void {
    this.followingUrl = true;
    switch (window.location.hash.slice(1)) {
      case 'libros':
        this.openBooks();
        break;
      case 'fotocopias':
        this.openCopies();
        break;
      case 'fotos':
        this.openPhotos();
        break;
      case 'pedidos':
        this.openCart();
        break;
      case 'cuenta':
        this.openAccount();
        break;
      case 'login':
        this.loggedUser() ? this.goHome() : this.openLogin();
        break;
      case 'admin':
        this.loggedUser()?.rol === 'ADMIN' ? this.openAdmin() : this.goHome();
        break;
      default:
        this.goHome();
    }
    this.followingUrl = false;
  }

  protected goHome(): void {
    this.showPage('inicio');
  }

  protected openLogin(returnTo: Pagina = this.page() === 'login' ? this.returnTo : 'inicio'): void {
    this.returnTo = returnTo;
    this.loginError.set('');
    this.registerMessage.set('');
    this.isRegistering.set(false);
    this.showPage('login');
  }

  protected openCart(): void {
    if (!this.loggedUser()) {
      this.openLogin('pedidos');
      return;
    }

    const user = this.loggedUser()!;
    this.cartError.set('');
    this.cartLoading.set(true);
    this.showPage('pedidos');
    this.http.get<Pedido[]>(`${API}/pedidos/cliente/${user.idUsuario}`).subscribe({
      next: (orders) => {
        if (this.page() !== 'admin') {
          this.setOrders(orders, user);
        }
        this.cartLoading.set(false);
      },
      error: () => {
        this.cartError.set('No se han podido cargar tus pedidos.');
        this.cartLoading.set(false);
      },
    });
  }

  protected openAccount(): void {
    if (!this.loggedUser()) {
      this.openLogin();
      return;
    }
    const user = this.loggedUser()!;
    this.accountData.set({ ...CUENTA_VACIA, nombre: user.nombre, email: user.email });
    this.accountError.set('');
    this.accountMessage.set('');
    this.showPage('cuenta');
  }

  protected updateAccountData(field: keyof CuentaData, value: string): void {
    this.accountData.update((data) => ({ ...data, [field]: value }));
  }

  protected saveAccount(): void {
    const user = this.loggedUser();
    if (!user) {
      return;
    }

    this.accountError.set('');
    this.accountMessage.set('');
    const data = this.accountData();
    if (!data.nombre.trim() || !data.email.trim()) {
      this.accountError.set('El nombre y el correo son obligatorios.');
      return;
    }

    this.http
      .put<Usuario>(`${API}/usuarios/${user.idUsuario}`, {
        nombre: data.nombre.trim(),
        email: data.email.trim(),
        password: data.password,
        passwordActual: data.passwordActual,
      })
      .subscribe({
        next: (updatedUser) => {
          this.loggedUser.set(updatedUser);
          this.accountData.set({
            ...CUENTA_VACIA,
            nombre: updatedUser.nombre,
            email: updatedUser.email,
          });
          this.accountMessage.set(
            data.password
              ? 'Tus datos se han actualizado y se ha cerrado la sesión en los demás dispositivos.'
              : 'Tus datos se han actualizado correctamente.',
          );
        },
        error: (error) => {
          this.accountError.set(this.serverMessage(error, 'No se han podido guardar tus datos.'));
        },
      });
  }

  protected openRegister(): void {
    this.loginError.set('');
    this.registerError.set('');
    this.registerMessage.set('');
    this.isRegistering.set(true);
    this.showPage('login');
  }

  protected updateRegisterData(field: keyof RegistroCliente, value: string): void {
    this.registerData.update((data) => ({ ...data, [field]: value }));
  }

  protected register(): void {
    this.registerError.set('');
    this.registerMessage.set('');
    const data = this.registerData();
    if (!data.nombre.trim() || !data.email.trim() || !data.password) {
      this.registerError.set('Nombre, email y contraseña son obligatorios.');
      return;
    }
    if (this.registering()) {
      return; // doble clic: el envío del correo tarda un poco
    }

    this.registering.set(true);
    this.http
      .post<Usuario>(`${API}/usuarios`, {
        nombre: data.nombre.trim(),
        email: data.email.trim(),
        password: data.password,
        rol: 'CLIENTE',
      })
      .subscribe({
        next: () => {
          this.registering.set(false);
          this.loginIdentifier.set(data.email.trim());
          this.loginPassword.set('');
          this.pendingVerificationEmail.set(data.email.trim());
          this.emailVerificationCode.set('');
          this.registerData.set({ nombre: '', email: '', password: '' });
        },
        error: (error) => {
          this.registering.set(false);
          this.registerError.set(
            error.status === 409
              ? error.error === 'El nombre de usuario ya se encuentra registrado'
                ? 'El nombre de usuario ya se encuentra registrado.'
                : 'El email ya se encuentra registrado.'
              : error.status === 503
                ? 'No se pudo enviar el correo de verificación. Comprueba la configuración SMTP.'
                : this.serverMessage(error, 'No se ha podido crear la cuenta. Inténtalo de nuevo.'),
          );
        },
      });
  }

  protected verifyEmail(): void {
    this.registerError.set('');
    this.registerMessage.set('');
    this.http
      .post(
        `${API}/usuarios/verificar-email`,
        {
          email: this.pendingVerificationEmail(),
          codigo: this.emailVerificationCode().trim(),
        },
        { responseType: 'text' },
      )
      .subscribe({
        // el servidor responde con un texto, no con JSON
        next: () => {
          this.pendingVerificationEmail.set('');
          this.emailVerificationCode.set('');
          this.registerMessage.set('Correo verificado correctamente. Ya puedes iniciar sesión.');
          this.isRegistering.set(false);
        },
        error: () => this.registerError.set('El código no es válido o ha caducado.'),
      });
  }

  protected resendCode(): void {
    this.registerError.set('');
    this.registerMessage.set('');
    this.http
      .post<void>(`${API}/usuarios/reenviar-codigo`, { email: this.pendingVerificationEmail() })
      .subscribe({
        next: () => {
          this.emailVerificationCode.set('');
          this.registerMessage.set('Te hemos enviado un código nuevo.');
        },
        error: (error) =>
          this.registerError.set(this.serverMessage(error, 'No se ha podido enviar el código.')),
      });
  }

  /** Deja la verificación a medias para usar otra cuenta; se puede retomar iniciando sesión. */
  protected cancelVerification(): void {
    this.pendingVerificationEmail.set('');
    this.emailVerificationCode.set('');
    this.openRegister();
  }

  protected login(): void {
    this.loginError.set('');
    this.http
      .post<Usuario>(`${API}/usuarios/login`, {
        email: this.loginIdentifier().trim(),
        password: this.loginPassword(),
      })
      .subscribe({
        next: (user) => {
          this.loggedUser.set(user);
          this.loginPassword.set('');
          this.registerMessage.set('');
          if (user.rol === 'ADMIN') {
            this.openAdmin();
          } else {
            this.loadCustomerOrders();
            this.openAfterLogin();
          }
        },
        error: (error: HttpErrorResponse) => {
          const pendingEmail = error.status === 403 ? error.error?.emailSinVerificar : null;
          if (pendingEmail) {
            this.loginPassword.set('');
            this.openRegister();
            this.pendingVerificationEmail.set(pendingEmail);
            this.registerMessage.set(
              'Tu correo todavía no está verificado. Escribe el código o pide otro.',
            );
          } else {
            this.loginError.set(
              error.status === 429
                ? this.serverMessage(error, 'Demasiados intentos. Espera unos minutos.')
                : error.status === 401
                  ? 'Usuario o contraseña incorrectos.'
                  : 'No se ha podido conectar con la tienda. Inténtalo de nuevo en unos minutos.',
            );
          }
        },
      });
  }

  private openAfterLogin(): void {
    switch (this.returnTo) {
      case 'pedidos':
        this.openCart();
        break;
      case 'libros':
        this.openBooks();
        break;
      case 'fotocopias':
        this.openCopies();
        break;
      case 'fotos':
        this.openPhotos();
        break;
      default:
        this.goHome();
    }
    this.returnTo = 'inicio';
  }

  protected logout(): void {
    this.http.post<void>(`${API}/usuarios/logout`, {}).subscribe({ error: () => undefined });
    this.loggedUser.set(null);
    this.clearPersonalData();
    this.goHome();
  }

  private handleSessionExpired(): void {
    if (!this.loggedUser()) {
      return; // visitante sin sesión: es lo normal
    }
    this.loggedUser.set(null);
    this.clearPersonalData();
    this.openLogin(this.page());
    this.loginError.set('Tu sesión ha caducado. Vuelve a iniciar sesión.');
  }

  /** Borra lo que el usuario dejó en pantalla, para que no lo vea quien use después el mismo ordenador. */
  private clearPersonalData(): void {
    this.pedidos.set([]);
    this.usuarios.set([]);
    this.userNames.set({});
    this.orderSearch.set('');
    this.accountData.set(CUENTA_VACIA);
    this.cancelBookEdit();
    this.newOrders.set(0);
    this.requestedBooks.set({});
    this.registerData.set({ nombre: '', email: '', password: '' });
    this.copyFiles.set([]);
    this.photoFiles.set([]);
    for (const texto of [
      this.loginIdentifier,
      this.loginPassword,
      this.loginError,
      this.registerError,
      this.registerMessage,
      this.pendingVerificationEmail,
      this.emailVerificationCode,
      this.accountError,
      this.accountMessage,
      this.requestMessage,
      this.cartError,
      this.error,
      this.adminMessage,
      this.adminError,
      this.copySelectedPages,
      this.copyNotes,
      this.copySubmitMessage,
      this.copySubmitError,
      this.copyFormatError,
      this.photoSubmitMessage,
      this.photoSubmitError,
      this.photoFormatError,
    ]) {
      texto.set('');
    }
  }

  /** Recupera la sesión a partir de la cookie HttpOnly (el servidor decide quién es el usuario). */
  private restoreAuthenticatedUser(): void {
    document.cookie = `${this.legacyAuthCookieName}=; Max-Age=0; Path=/; SameSite=Lax`;

    this.http.get<Usuario>(`${API}/usuarios/me`).subscribe({
      next: (user) => {
        this.loggedUser.set(user);
        if (
          user.rol === 'ADMIN' &&
          ['', '#admin'].includes(window.location.hash) &&
          this.page() === 'inicio'
        ) {
          this.openAdmin();
          return;
        }
        this.loadCustomerOrders();
        if (this.page() === 'inicio') {
          this.openFromUrl(); // si ya ha ido a otra pantalla, se queda en ella
        }
      },
      // 401: no hay sesión o ha caducado; se sigue como visitante.
      error: () => {
        this.loggedUser.set(null);
        if (this.page() === 'inicio') {
          this.openFromUrl();
        }
      },
    });
  }

  private loadCustomerOrders(): void {
    const user = this.loggedUser();
    if (!user) {
      return;
    }

    this.http.get<Pedido[]>(`${API}/pedidos/cliente/${user.idUsuario}`).subscribe({
      next: (orders) => {
        if (this.page() !== 'admin') {
          this.setOrders(orders, user);
        }
      },
      error: () => this.setOrders([], user),
    });
  }

  /** Guarda los pedidos recibidos, salvo que mientras llegaban se haya cerrado la sesión. */
  private setOrders(orders: Pedido[], user: Usuario): void {
    if (this.loggedUser()?.idUsuario === user.idUsuario) {
      this.pedidos.set(orders);
    }
  }

  /** Busca pedidos nuevos mientras el panel está abierto. Si falla, se vuelve a probar en la siguiente vuelta. */
  private refreshAdminOrders(): void {
    if (this.page() !== 'admin' || this.loggedUser()?.rol !== 'ADMIN') {
      return;
    }
    const lastId = Math.max(0, ...this.pedidos().map((pedido) => pedido.idPedido));
    this.http.get<Pedido[]>(`${API}/pedidos`).subscribe({
      next: (pedidos) => {
        if (this.page() !== 'admin') {
          return;
        }
        const added = pedidos.filter((pedido) => pedido.idPedido > lastId).length;
        this.pedidos.set(pedidos);
        this.newOrders.update((count) => count + added);
        if (added > 0) {
          this.loadUsers(); // puede ser de un cliente recién registrado
        }
      },
      error: () => undefined,
    });
  }

  protected openAdmin(): void {
    this.newOrders.set(0);
    this.showPage('admin');
    this.loadAdminData();
  }

  private loadAdminData(): void {
    const user = this.loggedUser()!;
    this.adminError.set('');
    this.http.get<Pedido[]>(`${API}/pedidos`).subscribe({
      next: (pedidos) => {
        if (this.page() === 'admin') {
          this.setOrders(pedidos, user);
        }
      },
      error: () => this.adminError.set('No se han podido cargar los pedidos.'),
    });
    this.loadUsers();
    this.loadAdminBooks();
  }

  private loadUsers(): void {
    this.http.get<Usuario[]>(`${API}/usuarios`).subscribe({
      next: (usuarios) => {
        this.usuarios.set(usuarios.filter((usuario) => usuario.rol.toUpperCase() !== 'ADMIN'));
        this.userNames.set(
          Object.fromEntries(usuarios.map((usuario) => [usuario.idUsuario, usuario.nombre])),
        );
      },
      error: () => this.adminError.set('No se han podido cargar los usuarios registrados.'),
    });
  }

  protected toggleUserBlock(usuario: Usuario): void {
    this.adminError.set('');
    this.http
      .patch<Usuario>(`${API}/usuarios/${usuario.idUsuario}/bloqueo`, {
        bloqueado: !usuario.bloqueado,
      })
      .subscribe({
        next: (updatedUser) =>
          this.usuarios.update((users) =>
            users.map((user) => (user.idUsuario === updatedUser.idUsuario ? updatedUser : user)),
          ),
        error: () => this.adminError.set('No se ha podido actualizar el acceso del usuario.'),
      });
  }

  protected customerName(pedido: Pedido): string {
    return this.userNames()[pedido.idCliente] || `Cliente #${pedido.idCliente}`;
  }

  protected orderStatus(pedido: Pedido): string {
    return pedido.estado.toUpperCase() === 'EN_PROCESO' ? 'PENDIENTE' : pedido.estado;
  }

  protected customerOrderStatus(pedido: Pedido): string {
    return ['LISTO', 'ACABADO', 'TERMINADO'].includes(pedido.estado.toUpperCase())
      ? 'Listo para recoger en tienda'
      : this.orderStatus(pedido);
  }

  /** JSON de detalles de cada pedido, parseado una sola vez cada vez que cambia la lista. */
  private readonly parsedOrderDetails = computed(
    () =>
      new Map(
        this.pedidos().map(
          (pedido) => [pedido.idPedido, this.parseDetails(pedido.detallesPedido)] as const,
        ),
      ),
  );

  protected orderDetails(pedido: Pedido): DetallesPedido {
    return this.parsedOrderDetails().get(pedido.idPedido) ?? {};
  }

  private parseDetails(json: string): DetallesPedido {
    try {
      return JSON.parse(json) as DetallesPedido;
    } catch {
      return {};
    }
  }

  /** LISTO: se avisa al cliente por correo. ENTREGADO: ya lo ha recogido y pagado. */
  protected markOrder(pedido: Pedido, nuevoEstado: 'LISTO' | 'ENTREGADO'): void {
    if (
      nuevoEstado === 'LISTO' &&
      !window.confirm(
        `¿Está terminado el pedido #${pedido.idPedido}? Se avisará al cliente por correo y se borrará su archivo.`,
      )
    ) {
      return;
    }
    this.adminError.set('');
    this.http.patch<Pedido>(`${API}/pedidos/${pedido.idPedido}/estado`, { nuevoEstado }).subscribe({
      next: (updatedOrder) => {
        this.pedidos.update((orders) =>
          orders.map((order) => (order.idPedido === updatedOrder.idPedido ? updatedOrder : order)),
        );
      },
      error: () => this.adminError.set('No se ha podido cambiar el estado del pedido.'),
    });
  }

  protected downloadOrderFile(pedido: Pedido): void {
    window.open(`${API}/pedidos/${pedido.idPedido}/archivo`, '_blank', 'noopener');
  }

  protected cancelOrder(pedido: Pedido): void {
    if (
      !window.confirm(
        `¿Seguro que quieres cancelar el pedido #${pedido.idPedido}? No se puede deshacer.`,
      )
    ) {
      return;
    }
    this.cartError.set('');
    this.http
      .patch<Pedido>(`${API}/pedidos/${pedido.idPedido}/estado`, {
        nuevoEstado: 'CANCELADO',
      })
      .subscribe({
        next: (updatedOrder) => {
          this.pedidos.update((orders) =>
            orders.map((order) =>
              order.idPedido === updatedOrder.idPedido ? updatedOrder : order,
            ),
          );
        },
        error: () => this.cartError.set('No se ha podido cancelar el pedido.'),
      });
  }

  protected removeCancelledOrder(pedido: Pedido): void {
    this.adminError.set('');
    this.http.delete<void>(`${API}/pedidos/${pedido.idPedido}`).subscribe({
      next: () =>
        this.pedidos.update((orders) =>
          orders.filter((order) => order.idPedido !== pedido.idPedido),
        ),
      error: () => this.adminError.set('No se ha podido quitar el pedido cancelado.'),
    });
  }

  protected updateNewBook(field: keyof ReturnType<typeof this.newBook>, value: string): void {
    this.newBook.update((book) => ({
      ...book,
      [field]: field === 'precio' ? Number(value) : value,
    }));
  }

  protected saveBook(): void {
    this.adminMessage.set('');
    this.adminError.set('');
    const book = this.newBook();
    if (!book.nombre.trim() || book.precio <= 0) {
      this.adminError.set('Indica un título y un precio mayor que cero.');
      return;
    }

    if (this.savingBook()) {
      return; // doble clic
    }

    this.savingBook.set(true);
    const editing = this.editingBook();
    const request = editing
      ? this.http.put<Producto>(`${API}/productos/${editing.idProducto}`, book)
      : this.http.post<Producto>(`${API}/productos`, { ...book, categoria: 'Libros' });
    request.subscribe({
      next: () => {
        this.savingBook.set(false);
        this.adminMessage.set(
          editing ? 'Libro modificado correctamente.' : 'Libro añadido correctamente al catálogo.',
        );
        this.cancelBookEdit();
        this.loadAdminBooks();
      },
      error: (error) => {
        this.savingBook.set(false);
        this.adminError.set(this.serverMessage(error, 'No se ha podido guardar el libro.'));
      },
    });
  }

  protected editBook(book: Producto): void {
    this.adminMessage.set('');
    this.adminError.set('');
    this.editingBook.set(book);
    this.newBook.set({
      nombre: book.nombre,
      autor: book.autor ?? '',
      isbn: book.isbn ?? '',
      descripcion: book.descripcion ?? '',
      precio: book.precio,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  protected cancelBookEdit(): void {
    this.editingBook.set(null);
    this.newBook.set(LIBRO_VACIO);
  }

  /** Los pedidos de ese libro no se pierden: guardan una copia de sus datos. */
  protected deleteBook(book: Producto): void {
    if (!window.confirm(`¿Borrar «${book.nombre}» del catálogo? No se puede deshacer.`)) {
      return;
    }
    this.adminMessage.set('');
    this.adminError.set('');
    this.http.delete<void>(`${API}/productos/${book.idProducto}`).subscribe({
      next: () => {
        this.adminMessage.set('Libro borrado.');
        if (this.editingBook()?.idProducto === book.idProducto) {
          this.cancelBookEdit();
        }
        this.loadAdminBooks();
      },
      error: (error) =>
        this.adminError.set(this.serverMessage(error, 'No se ha podido borrar el libro.')),
    });
  }

  private loadAdminBooks(): void {
    this.http.get<Producto[]>(`${API}/productos/buscar-libros`).subscribe({
      next: (books) => this.adminBooks.set(books.sort((a, b) => a.nombre.localeCompare(b.nombre))),
      error: () => this.adminError.set('No se han podido cargar los libros.'),
    });
  }

  protected openCopies(): void {
    this.showPage('fotocopias');
  }

  protected openPhotos(): void {
    this.showPage('fotos');
  }

  /** Busca con los filtros actuales desde la primera página. */
  protected searchBooks(): void {
    this.loadCatalog(1);
  }

  protected setCatalogFilter(filter: WritableSignal<string>, value: string): void {
    filter.set(value);
    this.searchBooks();
  }

  protected clearCatalogFilters(): void {
    this.searchTerm.set('');
    this.catalogLanguage.set('');
    this.catalogPrice.set('');
    this.catalogOrder.set('titulo');
    this.searchBooks();
  }

  protected goToCatalogPage(page: number): void {
    this.loadCatalog(page);
    document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  private loadCatalog(page: number): void {
    this.loading.set(true);
    this.error.set('');
    const [min, max] = PRECIOS[this.catalogPrice()] ?? [null, null];
    const params: Record<string, string> = {
      texto: this.searchTerm().trim(),
      idioma: this.catalogLanguage(),
      orden: this.catalogOrder(),
      pagina: String(page),
    };
    if (min !== null) params['precioMin'] = String(min);
    if (max !== null) params['precioMax'] = String(max);
    this.http.get<PaginaCatalogo>(`${API}/catalogo`, { params }).subscribe({
      next: (catalog) => {
        this.catalog.set(catalog);
        this.loading.set(false);
      },
      error: () => {
        this.error.set(
          'No se han podido cargar los libros. Comprueba que el backend esté iniciado.',
        );
        this.loading.set(false);
      },
    });
  }

  /** Ficha corta del libro: «Editorial Planeta · Colección Booket · 2019». */
  protected bookDetails(book: LibroCatalogo): string {
    return [
      book.editorial ? `Editorial ${book.editorial}` : '',
      book.coleccion && book.coleccion !== book.editorial ? `Colección ${book.coleccion}` : '',
      book.anio ? String(book.anio) : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  protected languageName(code: string): string {
    return IDIOMAS[code] ?? '';
  }

  /**
   * Portadas que se prueban en orden: la de la distribuidora al doble de tamaño, la normal y la de
   * la API de Open Library por ISBN. Si ninguna carga se ve la portada genérica.
   */
  protected catalogCovers(book: LibroCatalogo): string[] {
    const covers: string[] = [];
    if (book.imagenUrl?.includes('/imagenes_small/')) {
      covers.push(book.imagenUrl.replace('/imagenes_small/', '/imagenes_medium/'));
    }
    if (book.imagenUrl) {
      covers.push(book.imagenUrl);
    }
    covers.push(`https://covers.openlibrary.org/b/isbn/${book.isbn}-L.jpg?default=false`);
    return covers;
  }

  /** Pasa a la siguiente portada; las imágenes vacías o diminutas cuentan como fallo. */
  protected nextCover(event: Event, covers: string[]): void {
    const img = event.target as HTMLImageElement;
    if (event.type === 'load' && img.naturalWidth >= 60) {
      img.classList.add('loaded');
      return;
    }
    const next = Number(img.dataset['cover'] ?? 0) + 1;
    if (next < covers.length) {
      img.dataset['cover'] = String(next);
      img.src = covers[next];
    } else {
      img.hidden = true;
    }
  }

  /** Color de la portada genérica: siempre el mismo para cada libro. */
  protected coverTone(isbn: string): number {
    return [...isbn].reduce((sum, digit) => sum + Number(digit), 0) % 6;
  }

  protected requestCatalogBook(book: LibroCatalogo): void {
    if (!this.loggedUser()) {
      this.isUnauthenticatedOrderModalOpen.set(true);
      return;
    }
    if (this.requestedBooks()[book.isbn]) {
      return; // doble clic
    }
    this.requestMessage.set('');
    this.error.set('');
    this.markRequested(book.isbn, 'Enviando…');
    this.http
      .post<Pedido>(`${API}/pedidos/libros`, {
        idCliente: this.loggedUser()!.idUsuario,
        isbn: book.isbn,
        titulo: book.titulo,
      })
      .subscribe({
        next: (order) => {
          this.pedidos.update((orders) => [order, ...orders]);
          this.requestMessage.set(`Hemos recibido tu pedido de «${book.titulo}».`);
          this.markRequested(book.isbn, 'Pedido ✓');
          window.setTimeout(() => this.markRequested(book.isbn, ''), 3000);
        },
        error: (error) => {
          this.markRequested(book.isbn, '');
          this.error.set(
            this.serverMessage(error, 'No se ha podido registrar el pedido. Inténtalo de nuevo.'),
          );
        },
      });
  }

  private markRequested(key: string, text: string): void {
    this.requestedBooks.update((books) => ({ ...books, [key]: text }));
  }

  protected closeUnauthenticatedOrderModal(): void {
    this.isUnauthenticatedOrderModalOpen.set(false);
  }

  protected goToLoginFromOrderModal(): void {
    this.closeUnauthenticatedOrderModal();
    this.openLogin('libros');
  }

  /** Hay archivos enviándose: bloquea los botones para no duplicar pedidos. */
  protected readonly uploading = signal(false);
  protected readonly copyFiles = signal<File[]>([]);
  protected readonly copyFormatError = signal('');
  protected readonly copySize = signal('A4');
  protected readonly copyPaper = signal('80g');
  protected readonly copyColour = signal('color');
  protected readonly copySides = signal('1');
  protected readonly copyQuantity = signal(1);
  protected readonly copySelectedPages = signal('');
  protected readonly copyLaminated = signal(false);
  protected readonly copyOrientation = signal('vertical');
  protected readonly copyDocumentType = signal('documento');
  protected readonly slidesPerPage = signal('1');
  protected readonly copyBinding = signal('ninguno');
  protected readonly copyNotes = signal('');
  protected readonly copySubmitMessage = signal('');
  protected readonly copySubmitError = signal('');
  protected readonly acceptedCopyFormats = '.pdf,.doc,.docx,.odt,.jpg,.jpeg,.png';
  protected readonly photoFiles = signal<File[]>([]);
  protected readonly photoFormatError = signal('');
  protected readonly photoType = signal('fotos');
  protected readonly photoSize = signal('10x15');
  protected readonly photoQuantity = signal(1);
  protected readonly photoSubmitMessage = signal('');
  protected readonly photoSubmitError = signal('');
  protected readonly acceptedPhotoFormats = '.jpg,.jpeg,.png,.webp';

  protected readonly photoTypes: PhotoOption[] = [
    { value: 'fotos', label: 'Fotos', price: 0 },
    { value: 'fotomontaje', label: 'Fotomontaje', price: 0 },
    { value: 'borde', label: 'Foto con borde', price: 0 },
    { value: 'calendario-anual', label: 'Calendario anual', price: 0 },
    { value: 'calendario-mensual', label: 'Calendario mensual', price: 0 },
    { value: 'mini-prints', label: 'Mini prints', price: 0 },
  ];

  protected readonly photoOptionsByType: Record<string, PhotoOption[]> = {
    fotos: [
      { value: '10x15', label: '10 × 15 cm', price: 0.4 },
      { value: '15x15', label: '15 × 15 cm', price: 0.7 },
      { value: '13x18', label: '13 × 18 cm', price: 0.75 },
      { value: '15x20', label: '15 × 20 cm', price: 0.75 },
    ],
    fotomontaje: [
      { value: '15x15', label: '15 × 15 cm', price: 1.8 },
      { value: '15x20', label: '15 × 20 cm', price: 1.8 },
    ],
    borde: [
      { value: '10x15', label: '10 × 15 cm', price: 0.6 },
      { value: '13x18', label: '13 × 18 cm', price: 0.8 },
      { value: '15x15', label: '15 × 15 cm', price: 1.0 },
      { value: '15x20', label: '15 × 20 cm', price: 1.0 },
    ],
    'calendario-anual': [
      { value: '13x18', label: '13 × 18 cm', price: 1.0 },
      { value: '15x20', label: '15 × 20 cm', price: 1.0 },
    ],
    'calendario-mensual': [{ value: '15x20', label: '15 × 20 cm', price: 1.0 }],
    'mini-prints': [
      { value: 'mini-5x15', label: '5 × 15 cm', price: 0.6 },
      { value: 'mini-7.5x15', label: '7,5 × 15 cm', price: 0.6 },
      { value: 'mini-9-3.3x5', label: 'Nueve de 3,3 × 5 cm', price: 0.6 },
      { value: 'mini-4-5x7.5', label: 'Cuatro de 5 × 7,5 cm', price: 0.6 },
      { value: 'mini-2-7.5x10', label: 'Dos de 7,5 × 10 cm', price: 0.6 },
      { value: 'mini-4-7.5x7.5', label: 'Cuatro de 7,5 × 7,5 cm', price: 1.2 },
    ],
  };

  protected photoOptions(): PhotoOption[] {
    return this.photoOptionsByType[this.photoType()] ?? [];
  }

  protected selectPhotoType(type: string): void {
    this.photoType.set(type);
    this.photoSize.set(this.photoOptionsByType[type]?.[0]?.value ?? '10x15');
  }

  protected photoTypeLabel(value?: string): string {
    return this.photoTypes.find((type) => type.value === value)?.label ?? 'Fotos';
  }

  protected photoSizeLabel(type?: string, size?: string): string {
    return (
      this.photoOptionsByType[type ?? 'fotos']?.find((option) => option.value === size)?.label ??
      size ??
      '10 × 15 cm'
    );
  }

  protected handleCopyFileInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.addCopyFiles(input.files);
    input.value = '';
  }

  protected handleCopyDrop(event: DragEvent): void {
    event.preventDefault();
    this.addCopyFiles(event.dataTransfer?.files ?? null);
  }

  protected addCopyFiles(fileList: FileList | null): void {
    if (!fileList) return;
    const allowed = ['pdf', 'doc', 'docx', 'odt', 'jpg', 'jpeg', 'png'];
    const incoming = Array.from(fileList);
    const invalid = incoming.filter(
      (file) => !allowed.includes(file.name.split('.').pop()?.toLowerCase() ?? ''),
    );
    if (invalid.length > 0) {
      this.copyFormatError.set('Solo se aceptan archivos PDF, DOC, DOCX, ODT, JPG y PNG.');
    } else if (this.tooBig(incoming).length > 0) {
      this.copyFormatError.set(this.tooBigMessage(incoming));
    } else {
      this.copyFormatError.set('');
      this.copyFiles.update((files) => [...files, ...incoming]);
    }
  }

  private tooBig(files: File[]): File[] {
    return files.filter((file) => file.size > MAX_FILE_MB * 1024 * 1024);
  }

  private tooBigMessage(files: File[]): string {
    return `Cada archivo puede ocupar ${MAX_FILE_MB} MB como máximo: ${this.tooBig(files)
      .map((file) => file.name)
      .join(', ')}.`;
  }

  protected removeCopyFile(index: number): void {
    this.copyFiles.update((files) => files.filter((_, fileIndex) => fileIndex !== index));
  }

  protected selectedPageCount(value: string): number | null {
    const text = value.trim();
    if (!text) {
      return null;
    }
    const pages = new Set<number>();
    for (const part of text.split(',')) {
      const range = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      if (!range) {
        return null;
      }
      const start = Number(range[1]);
      const end = range[2] ? Number(range[2]) : start;
      if (start < 1 || end < start || end - start > 10000) {
        return null;
      }
      for (let page = start; page <= end; page += 1) {
        pages.add(page);
      }
    }
    return pages.size > 0 ? pages.size : null;
  }

  protected async submitCopyRequest(): Promise<void> {
    if (!this.loggedUser()) {
      this.openLogin('fotocopias');
      return;
    }
    if (this.copyFiles().length === 0 || this.uploading()) {
      return;
    }

    this.copySubmitMessage.set('');
    this.copySubmitError.set('');
    const selectedPages = this.copySelectedPages().trim();
    const selectedPageCount = this.selectedPageCount(selectedPages);
    if (selectedPages && selectedPageCount === null) {
      this.copySubmitError.set('Indica las páginas con un formato válido, por ejemplo: 1,3-5,8.');
      return;
    }

    const configuration = [
      `Páginas: ${selectedPages || 'Todas'}`,
      `Tamaño: ${this.copySize()}`,
      `Caras: ${this.copySides() === '2' ? '2 caras' : '1 cara'}`,
      `Orientación: ${this.copyOrientation()}`,
      `Tipo: ${this.copyDocumentType() === 'diapositivas' ? `Diapositivas (${this.slidesPerPage()} por página)` : 'Documento'}`,
      `Encuadernación: ${this.copyBinding() === 'ninguno' ? 'Sin encuadernar' : `${this.copyBinding()} páginas`}`,
    ].join(' · ');
    const notes = this.copyNotes().trim();

    const { sent, errors } = await this.sendOrderPerFile(
      `${API}/pedidos/fotocopias/upload`,
      this.copyFiles,
      {
        idCliente: String(this.loggedUser()!.idUsuario),
        tamanoPapel: this.copySize(),
        gramaje: this.copyPaper(),
        tipoFotocopia: this.copyColour() === 'color' ? 'Color' : 'Blanco y negro',
        caras: this.copySides(),
        encuadernado: this.copyBinding(),
        paginasSeleccionadas: selectedPages,
        diapositivasPorPagina:
          this.copyDocumentType() === 'diapositivas' ? this.slidesPerPage() : '1',
        numeroCopias: String(Math.max(1, Math.floor(this.copyQuantity()))),
        plastificado: String(this.copyLaminated()),
        notas: notes ? `${configuration} · ${notes}` : configuration,
      },
    );
    this.copySubmitMessage.set(this.sentMessage(sent));
    this.copySubmitError.set(errors.join(' '));
    if (errors.length === 0) {
      this.copyNotes.set('');
      this.copySelectedPages.set('');
    }
  }

  /**
   * Crea un pedido por cada archivo, de uno en uno y con las mismas opciones.
   * Los enviados salen de la lista; los que fallan se quedan para poder reintentarlos.
   */
  private async sendOrderPerFile(
    url: string,
    files: WritableSignal<File[]>,
    options: Record<string, string>,
  ): Promise<{ sent: number; errors: string[] }> {
    const errors: string[] = [];
    let sent = 0;
    const userId = this.loggedUser()?.idUsuario;
    this.uploading.set(true);
    for (const file of files()) {
      const formData = new FormData();
      Object.entries(options).forEach(([name, value]) => formData.append(name, value));
      formData.append('archivo', file, file.name);
      try {
        const order = await firstValueFrom(this.http.post<Pedido>(url, formData));
        if (this.loggedUser()?.idUsuario !== userId) {
          break; // ha cerrado sesión mientras se enviaba
        }
        this.pedidos.update((orders) => [order, ...orders]);
        files.update((pending) => pending.filter((other) => other !== file));
        sent += 1;
      } catch (error) {
        if (this.loggedUser()?.idUsuario !== userId) {
          break;
        }
        errors.push(
          `${file.name}: ${this.serverMessage(error, 'No se ha podido enviar la solicitud. Inténtalo de nuevo.')}`,
        );
      }
    }
    this.uploading.set(false);
    return this.loggedUser()?.idUsuario === userId ? { sent, errors } : { sent: 0, errors: [] };
  }

  /** Mensaje de error del servidor o, si no trae ninguno, el indicado. */
  private serverMessage(error: unknown, fallback: string): string {
    const body = error instanceof HttpErrorResponse ? error.error : null;
    const message = typeof body === 'string' ? body : body?.message;
    return typeof message === 'string' && message.trim() ? message : fallback;
  }

  private sentMessage(sent: number): string {
    if (sent === 0) {
      return '';
    }
    return sent === 1
      ? 'Solicitud enviada correctamente. La revisaremos en el panel de administración.'
      : `${sent} solicitudes enviadas correctamente, una por archivo. Las revisaremos en el panel de administración.`;
  }

  protected handlePhotoFileInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.addPhotoFiles(input.files);
    input.value = '';
  }

  protected handlePhotoDrop(event: DragEvent): void {
    event.preventDefault();
    this.addPhotoFiles(event.dataTransfer?.files ?? null);
  }

  protected addPhotoFiles(fileList: FileList | null): void {
    if (!fileList) return;
    const allowed = ['jpg', 'jpeg', 'png', 'webp'];
    const incoming = Array.from(fileList);
    const invalid = incoming.filter(
      (file) => !allowed.includes(file.name.split('.').pop()?.toLowerCase() ?? ''),
    );
    if (invalid.length > 0) {
      this.photoFormatError.set('Solo se aceptan fotografías JPG, JPEG, PNG y WEBP.');
    } else if (this.tooBig(incoming).length > 0) {
      this.photoFormatError.set(this.tooBigMessage(incoming));
    } else {
      this.photoFormatError.set('');
      this.photoFiles.update((files) => [...files, ...incoming]);
    }
  }

  protected removePhotoFile(index: number): void {
    this.photoFiles.update((files) => files.filter((_, fileIndex) => fileIndex !== index));
  }

  protected async submitPhotoRequest(): Promise<void> {
    if (!this.loggedUser()) {
      this.openLogin('fotos');
      return;
    }
    if (this.photoFiles().length === 0 || this.uploading()) {
      return;
    }

    this.photoSubmitMessage.set('');
    this.photoSubmitError.set('');
    const { sent, errors } = await this.sendOrderPerFile(
      `${API}/pedidos/fotografias/upload`,
      this.photoFiles,
      {
        idCliente: String(this.loggedUser()!.idUsuario),
        tipoImpresion: this.photoType(),
        tamano: this.photoSize(),
        numeroCopias: String(Math.max(1, Math.floor(this.photoQuantity()))),
      },
    );
    this.photoSubmitMessage.set(this.sentMessage(sent));
    this.photoSubmitError.set(errors.join(' '));
  }
}
