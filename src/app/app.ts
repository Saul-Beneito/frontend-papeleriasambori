import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, NgTemplateOutlet, isPlatformBrowser } from '@angular/common';
import { API_URL } from './credentials.interceptor';
import { PLATFORM_ID } from '@angular/core';

interface Producto {
  idProducto: number;
  nombre: string;
  descripcion?: string;
  precio: number;
  stock: number;
  categoria: string;
  autor?: string;
  isbn?: string;
}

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
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Pantallas de la aplicación. Solo hay una visible a la vez. */
type Pagina = 'inicio' | 'libros' | 'productos' | 'fotocopias' | 'fotos' | 'privacidad'
  | 'pedidos' | 'cuenta' | 'login' | 'admin';

const API = `${API_URL}/api`;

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
  protected readonly heroImages = ['/tienda-2.png', '/tienda-3.png', '/tienda-1.png'];
  protected readonly page = signal<Pagina>('inicio');
  protected readonly isRegistering = signal(false);
  protected readonly isUnauthenticatedOrderModalOpen = signal(false);
  protected readonly books = signal<Producto[]>([]);
  protected readonly products = signal<Producto[]>([]);
  protected readonly productSearch = signal('');
  protected readonly productCategory = signal('');
  protected readonly pedidos = signal<Pedido[]>([]);
  protected readonly customerOrders = computed(() =>
    this.pedidos().filter((pedido) => pedido.estado.toUpperCase() !== 'CANCELADO')
  );
  protected readonly hasCustomerOrders = computed(() => this.customerOrders().length > 0);
  protected readonly userNames = signal<Record<number, string>>({});
  protected readonly adminTab = signal<'books' | 'pending' | 'completed' | 'users' | 'blocked'>('pending');
  protected readonly usuarios = signal<Usuario[]>([]);
  protected readonly blockedUsers = computed(() => this.usuarios().filter((usuario) => usuario.bloqueado));
  protected readonly orderSearch = signal('');
  protected readonly pendingOrders = computed(() =>
    this.pedidos().filter((pedido) => !ESTADOS_ACABADOS.includes(pedido.estado.toUpperCase()))
  );
  protected readonly completedOrders = computed(() =>
    this.pedidos().filter((pedido) => ESTADOS_ACABADOS.includes(pedido.estado.toUpperCase()))
  );
  protected readonly visibleOrders = computed(() => {
    const orders = this.adminTab() === 'pending' ? this.pendingOrders() : this.completedOrders();
    const search = this.orderSearch().trim().toLocaleLowerCase();
    if (!search) {
      return orders;
    }
    return orders.filter((pedido) => this.customerName(pedido).toLocaleLowerCase().includes(search));
  });
  protected readonly loggedUser = signal<Usuario | null>(null);
  protected readonly loginIdentifier = signal('');
  protected readonly loginPassword = signal('');
  protected readonly loginError = signal('');
  protected readonly registerError = signal('');
  protected readonly registerMessage = signal('');
  protected readonly emailVerificationCode = signal('');
  protected readonly pendingVerificationEmail = signal('');
  protected readonly registerData = signal<RegistroCliente>({ nombre: '', email: '', password: '' });
  protected readonly adminMessage = signal('');
  protected readonly adminError = signal('');
  protected readonly newBook = signal({
    nombre: '',
    autor: '',
    isbn: '',
    descripcion: '',
    precio: 0,
    stock: 0,
  });
  protected readonly searchTerm = signal('');
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly requestMessage = signal('');
  protected readonly cartNotification = signal('');
  protected readonly cartError = signal('');
  protected readonly cartLoading = signal(false);
  protected readonly accountData = signal<CuentaData>({ nombre: '', email: '', password: '' });
  protected readonly accountError = signal('');
  protected readonly accountMessage = signal('');
  protected readonly installButtonVisible = signal(false);

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      this.heroCarouselTimer = window.setInterval(() => this.nextHeroSlide(), 5000);
      window.addEventListener('beforeinstallprompt', this.handleBeforeInstallPrompt);
      window.addEventListener('appinstalled', this.handleAppInstalled);
      this.installButtonVisible.set(!window.matchMedia('(display-mode: standalone)').matches);
      this.restoreAuthenticatedUser();
    }
  }

  ngOnDestroy(): void {
    if (this.heroCarouselTimer !== undefined) {
      window.clearInterval(this.heroCarouselTimer);
    }
    if (isPlatformBrowser(this.platformId)) {
      window.removeEventListener('beforeinstallprompt', this.handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', this.handleAppInstalled);
    }
  }

  protected async installPwa(): Promise<void> {
    if (!this.deferredInstallPrompt) {
      const message = window.isSecureContext
        ? 'Este navegador todavía no ofrece la instalación automática. Abre su menú y selecciona "Instalar aplicación" o "Añadir a pantalla de inicio".'
        : 'La instalación requiere HTTPS. En desarrollo usa localhost o publica la web con HTTPS.';
      window.alert(message);
      return;
    }

    const installPrompt = this.deferredInstallPrompt;
    this.deferredInstallPrompt = null;
    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
    } catch (error) {
      this.deferredInstallPrompt = installPrompt;
      console.error('No se pudo abrir el diálogo de instalación de la PWA.', error);
    }
  }

  protected nextHeroSlide(): void {
    this.heroSlide.update((slide) => (slide + 1) % this.heroImages.length);
  }

  protected openBooks(): void {
    this.requestMessage.set('');
    this.page.set('libros');
    setTimeout(() => this.searchBooks());
  }

  protected goHome(): void {
    this.page.set('inicio');
  }

  protected openLogin(): void {
    this.loginError.set('');
    this.isRegistering.set(false);
    this.page.set('login');
  }

  protected openCart(): void {
    if (!this.loggedUser()) {
      this.openLogin();
      return;
    }

    this.cartError.set('');
    this.cartLoading.set(true);
    this.page.set('pedidos');
    this.http.get<Pedido[]>(`${API}/pedidos/cliente/${this.loggedUser()!.idUsuario}`)
      .subscribe({
        next: (orders) => {
          this.pedidos.set(orders);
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
    this.accountData.set({ nombre: user.nombre, email: user.email, password: '' });
    this.accountError.set('');
    this.accountMessage.set('');
    this.page.set('cuenta');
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

    this.http.put<Usuario>(`${API}/usuarios/${user.idUsuario}`, {
      nombre: data.nombre.trim(),
      email: data.email.trim(),
      password: data.password,
    }).subscribe({
      next: (updatedUser) => {
        this.loggedUser.set(updatedUser);
        this.accountData.set({ nombre: updatedUser.nombre, email: updatedUser.email, password: '' });
        this.accountMessage.set('Tus datos se han actualizado correctamente.');
      },
      error: (error) => {
        this.accountError.set(error.status === 409
          ? 'El email ya se encuentra registrado.'
          : 'No se han podido guardar tus datos.');
      },
    });
  }

  protected openRegister(): void {
    this.loginError.set('');
    this.registerError.set('');
    this.registerMessage.set('');
    this.isRegistering.set(true);
    this.page.set('login');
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

    this.http.post<Usuario>(`${API}/usuarios`, {
      nombre: data.nombre.trim(),
      email: data.email.trim(),
      password: data.password,
      rol: 'CLIENTE',
    }).subscribe({
      next: () => {
        this.loginIdentifier.set(data.email.trim());
        this.loginPassword.set('');
        this.pendingVerificationEmail.set(data.email.trim());
        this.emailVerificationCode.set('');
        this.registerData.set({ nombre: '', email: '', password: '' });
        this.registerMessage.set('Te hemos enviado un código de verificación por correo.');
      },
      error: (error) => {
        this.registerError.set(error.status === 409
          ? error.error === 'El nombre de usuario ya se encuentra registrado'
            ? 'El nombre de usuario ya se encuentra registrado.'
            : 'El email ya se encuentra registrado.'
          : error.status === 503
            ? 'No se pudo enviar el correo de verificación. Comprueba la configuración SMTP.'
          : 'No se ha podido crear la cuenta. Inténtalo de nuevo.');
      },
    });
  }

  protected verifyEmail(): void {
    this.registerError.set('');
    this.http.post(`${API}/usuarios/verificar-email`, {
      email: this.pendingVerificationEmail(),
      codigo: this.emailVerificationCode().trim(),
    }).subscribe({
      next: () => {
        this.pendingVerificationEmail.set('');
        this.emailVerificationCode.set('');
        this.registerMessage.set('Correo verificado correctamente. Ya puedes iniciar sesión.');
        this.isRegistering.set(false);
      },
      error: () => this.registerError.set('El código no es válido o ha caducado.'),
    });
  }

  protected login(): void {
    this.loginError.set('');
    this.http.post<Usuario>(`${API}/usuarios/login`, {
      email: this.loginIdentifier().trim(),
      password: this.loginPassword(),
    }).subscribe({
      next: (user) => {
        this.loggedUser.set(user);
        if (user.rol === 'ADMIN') {
          this.page.set('admin');
          this.loadAdminData();
        } else {
          this.loadCustomerOrders();
          this.goHome();
        }
      },
      error: () => this.loginError.set('Usuario o contraseña incorrectos.'),
    });
  }

  protected logout(): void {
    this.http.post<void>(`${API}/usuarios/logout`, {}).subscribe({ error: () => undefined });
    this.loggedUser.set(null);
    this.pedidos.set([]);
    this.usuarios.set([]);
    this.goHome();
  }

  /** Recupera la sesión a partir de la cookie HttpOnly (el servidor decide quién es el usuario). */
  private restoreAuthenticatedUser(): void {
    document.cookie = `${this.legacyAuthCookieName}=; Max-Age=0; Path=/; SameSite=Lax`;

    this.http.get<Usuario>(`${API}/usuarios/me`).subscribe({
      next: (user) => {
        this.loggedUser.set(user);
        if (user.rol === 'ADMIN') {
          this.page.set('admin');
          this.loadAdminData();
        } else {
          this.loadCustomerOrders();
        }
      },
      // 401: no hay sesión o ha caducado; se sigue como visitante.
      error: () => this.loggedUser.set(null),
    });
  }

  private loadCustomerOrders(): void {
    const user = this.loggedUser();
    if (!user) {
      return;
    }

    this.http.get<Pedido[]>(`${API}/pedidos/cliente/${user.idUsuario}`).subscribe({
      next: (orders) => this.pedidos.set(orders),
      error: () => this.pedidos.set([]),
    });
  }

  protected loadAdminData(): void {
    this.adminError.set('');
    this.http.get<Pedido[]>(`${API}/pedidos`).subscribe({
      next: (pedidos) => this.pedidos.set(pedidos),
      error: () => this.adminError.set('No se han podido cargar los pedidos.'),
    });
    this.http.get<Usuario[]>(`${API}/usuarios`).subscribe({
      next: (usuarios) => {
        this.usuarios.set(usuarios.filter((usuario) => usuario.rol.toUpperCase() !== 'ADMIN'));
        this.userNames.set(Object.fromEntries(usuarios.map((usuario) => [usuario.idUsuario, usuario.nombre])));
      },
      error: () => this.adminError.set('No se han podido cargar los usuarios registrados.'),
    });
  }

  protected toggleUserBlock(usuario: Usuario): void {
    this.adminError.set('');
    this.http.patch<Usuario>(`${API}/usuarios/${usuario.idUsuario}/bloqueo`, {
      bloqueado: !usuario.bloqueado,
    }).subscribe({
      next: (updatedUser) => this.usuarios.update((users) => users.map((user) =>
        user.idUsuario === updatedUser.idUsuario ? updatedUser : user
      )),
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
  private readonly parsedOrderDetails = computed(() => new Map(
    this.pedidos().map((pedido) => [pedido.idPedido, this.parseDetails(pedido.detallesPedido)] as const)
  ));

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

  protected markOrderAsFinished(pedido: Pedido): void {
    this.adminError.set('');
    this.http.patch<Pedido>(`${API}/pedidos/${pedido.idPedido}/estado`, {
      nuevoEstado: 'LISTO',
    }).subscribe({
      next: (updatedOrder) => {
        this.pedidos.update((orders) => orders.map((order) =>
          order.idPedido === updatedOrder.idPedido ? updatedOrder : order
        ));
      },
      error: () => this.adminError.set('No se ha podido marcar el pedido como terminado.'),
    });
  }

  protected downloadOrderFile(pedido: Pedido): void {
    window.open(`${API}/pedidos/${pedido.idPedido}/archivo`, '_blank', 'noopener');
  }

  protected cancelOrder(pedido: Pedido): void {
    this.cartError.set('');
    this.http.patch<Pedido>(`${API}/pedidos/${pedido.idPedido}/estado`, {
      nuevoEstado: 'CANCELADO',
    }).subscribe({
      next: (updatedOrder) => {
        this.pedidos.update((orders) => orders.map((order) =>
          order.idPedido === updatedOrder.idPedido ? updatedOrder : order
        ));
      },
      error: () => this.cartError.set('No se ha podido cancelar el pedido.'),
    });
  }

  protected removeCancelledOrder(pedido: Pedido): void {
    this.adminError.set('');
    this.http.delete<void>(`${API}/pedidos/${pedido.idPedido}`).subscribe({
      next: () => this.pedidos.update((orders) => orders.filter((order) => order.idPedido !== pedido.idPedido)),
      error: () => this.adminError.set('No se ha podido quitar el pedido cancelado.'),
    });
  }

  protected updateNewBook(field: keyof ReturnType<typeof this.newBook>, value: string): void {
    this.newBook.update((book) => ({
      ...book,
      [field]: field === 'precio' || field === 'stock' ? Number(value) : value,
    }));
  }

  protected addBook(): void {
    this.adminMessage.set('');
    this.adminError.set('');
    const book = this.newBook();
    if (!book.nombre.trim() || book.precio <= 0 || book.stock < 0) {
      this.adminError.set('Indica un título, un precio mayor que cero y un stock válido.');
      return;
    }

    this.http.post<Producto>(`${API}/productos`, {
      ...book,
      categoria: 'Libros',
    }).subscribe({
      next: () => {
        this.adminMessage.set('Libro añadido correctamente al catálogo.');
        this.newBook.set({ nombre: '', autor: '', isbn: '', descripcion: '', precio: 0, stock: 0 });
      },
      error: () => this.adminError.set('No se ha podido añadir el libro.'),
    });
  }

  protected openCopies(): void {
    this.page.set('fotocopias');
  }

  protected openPhotos(): void {
    this.page.set('fotos');
  }

  protected openProducts(): void {
    this.page.set('productos');
    setTimeout(() => this.searchProducts());
  }

  protected openPrivacy(): void {
    this.page.set('privacidad');
  }

  protected searchBooks(): void {
    this.loading.set(true);
    this.error.set('');
    const termino = encodeURIComponent(this.searchTerm().trim());
    this.http.get<Producto[]>(`${API}/productos/buscar-libros?termino=${termino}`)
      .subscribe({
        next: (books) => {
          this.books.set(books);
          this.loading.set(false);
        },
        error: () => {
          this.error.set('No se han podido cargar los libros. Comprueba que el backend esté iniciado.');
          this.loading.set(false);
        },
      });
  }

  protected searchProducts(): void {
    this.loading.set(true);
    this.error.set('');
    const params = new URLSearchParams();
    const search = this.productSearch().trim();
    const category = this.productCategory();
    if (search) {
      params.set('buscar', search);
    }
    if (category) {
      params.set('categoria', category);
    }
    const query = params.toString();
    this.http.get<Producto[]>(`${API}/productos${query ? `?${query}` : ''}`)
      .subscribe({
        next: (products) => {
          this.products.set(products);
          this.loading.set(false);
        },
        error: () => {
          this.error.set('No se han podido cargar los productos. Comprueba que el backend esté iniciado.');
          this.loading.set(false);
        },
      });
  }

  protected requestProduct(product: Producto): void {
    if (!this.loggedUser()) {
      this.isUnauthenticatedOrderModalOpen.set(true);
      return;
    }

    this.requestMessage.set('');
    this.http.post<Pedido>(`${API}/pedidos/compra`, {
      idCliente: this.loggedUser()!.idUsuario,
      items: [{ idProducto: product.idProducto, cantidad: 1 }],
      notas: `Solicitud de producto: ${product.nombre}`,
    }).subscribe({
      next: (order) => {
        this.pedidos.update((orders) => [order, ...orders]);
        this.requestMessage.set(`Hemos recibido tu pedido de «${product.nombre}».`);
        this.cartNotification.set(`«${product.nombre}» se ha añadido al carrito correctamente.`);
        window.setTimeout(() => this.cartNotification.set(''), 3500);
      },
      error: () => this.error.set('No se ha podido registrar el pedido. Inténtalo de nuevo.'),
    });
  }

  protected requestBook(book: Producto): void {
    if (!this.loggedUser()) {
      this.isUnauthenticatedOrderModalOpen.set(true);
      return;
    }

    this.requestMessage.set('');
    const clienteId = this.loggedUser()!.idUsuario;
    this.http.post<Pedido>(`${API}/pedidos/libros`, {
      idCliente: clienteId,
      idProducto: book.idProducto,
    }).subscribe({
      next: (order) => {
        this.pedidos.update((orders) => [order, ...orders]);
        this.requestMessage.set(`Hemos recibido tu pedido de «${book.nombre}».`);
      },
      error: () => this.error.set('No se ha podido registrar el pedido. Inténtalo de nuevo.'),
    });
  }

  protected closeUnauthenticatedOrderModal(): void {
    this.isUnauthenticatedOrderModalOpen.set(false);
  }

  protected goToLoginFromOrderModal(): void {
    this.closeUnauthenticatedOrderModal();
    this.openLogin();
  }

  protected coverUrl(book: Producto): string {
    return book.isbn
      ? `https://covers.openlibrary.org/b/isbn/${book.isbn}-M.jpg`
      : '';
  }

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
      { value: '10x15', label: '10 × 15 cm', price: 0.40 },
      { value: '15x15', label: '15 × 15 cm', price: 0.70 },
      { value: '13x18', label: '13 × 18 cm', price: 0.75 },
      { value: '15x20', label: '15 × 20 cm', price: 0.75 },
    ],
    fotomontaje: [
      { value: '15x15', label: '15 × 15 cm', price: 1.80 },
      { value: '15x20', label: '15 × 20 cm', price: 1.80 },
    ],
    borde: [
      { value: '10x15', label: '10 × 15 cm', price: 0.60 },
      { value: '13x18', label: '13 × 18 cm', price: 0.80 },
      { value: '15x15', label: '15 × 15 cm', price: 1.00 },
      { value: '15x20', label: '15 × 20 cm', price: 1.00 },
    ],
    'calendario-anual': [
      { value: '13x18', label: '13 × 18 cm', price: 1.00 },
      { value: '15x20', label: '15 × 20 cm', price: 1.00 },
    ],
    'calendario-mensual': [
      { value: '15x20', label: '15 × 20 cm', price: 1.00 },
    ],
    'mini-prints': [
      { value: 'mini-5x15', label: '5 × 15 cm', price: 0.60 },
      { value: 'mini-7.5x15', label: '7,5 × 15 cm', price: 0.60 },
      { value: 'mini-9-3.3x5', label: 'Nueve de 3,3 × 5 cm', price: 0.60 },
      { value: 'mini-4-5x7.5', label: 'Cuatro de 5 × 7,5 cm', price: 0.60 },
      { value: 'mini-2-7.5x10', label: 'Dos de 7,5 × 10 cm', price: 0.60 },
      { value: 'mini-4-7.5x7.5', label: 'Cuatro de 7,5 × 7,5 cm', price: 1.20 },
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
    return this.photoOptionsByType[type ?? 'fotos']?.find((option) => option.value === size)?.label ?? size ?? '10 × 15 cm';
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
    const invalid = incoming.filter((file) => !allowed.includes(file.name.split('.').pop()?.toLowerCase() ?? ''));
    if (invalid.length > 0) {
      this.copyFormatError.set('Solo se aceptan archivos PDF, DOC, DOCX, ODT, JPG y PNG.');
    } else {
      this.copyFormatError.set('');
      this.copyFiles.update((files) => [...files, ...incoming]);
    }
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

  protected submitCopyRequest(): void {
    if (!this.loggedUser()) {
      this.openLogin();
      return;
    }
    if (this.copyFiles().length === 0) {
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
    const file = this.copyFiles()[0];
    const formData = new FormData();
    formData.append('idCliente', String(this.loggedUser()!.idUsuario));
    formData.append('tamanoPapel', this.copySize());
    formData.append('gramaje', this.copyPaper());
    formData.append('tipoFotocopia', this.copyColour() === 'color' ? 'Color' : 'Blanco y negro');
    formData.append('caras', this.copySides());
    formData.append('encuadernado', this.copyBinding());
    formData.append('numeroPaginas', String(selectedPageCount ?? Math.max(1, this.copyQuantity())));
    formData.append('paginasSeleccionadas', selectedPages);
    formData.append('diapositivasPorPagina', this.copyDocumentType() === 'diapositivas' ? this.slidesPerPage() : '1');
    formData.append('numeroCopias', '1');
    formData.append('plastificado', String(this.copyLaminated()));
    const configuration = [
      `Páginas: ${selectedPages || 'Todas'}`,
      `Tamaño: ${this.copySize()}`,
      `Caras: ${this.copySides() === '2' ? '2 caras' : '1 cara'}`,
      `Orientación: ${this.copyOrientation()}`,
      `Tipo: ${this.copyDocumentType() === 'diapositivas' ? `Diapositivas (${this.slidesPerPage()} por página)` : 'Documento'}`,
      `Encuadernación: ${this.copyBinding() === 'ninguno' ? 'Sin encuadernar' : `${this.copyBinding()} páginas`}`,
    ].join(' · ');
    const notes = this.copyNotes().trim();
    formData.append('notas', notes ? `${configuration} · ${notes}` : configuration);
    formData.append('archivo', file, file.name);
    this.http.post<Pedido>(`${API}/pedidos/fotocopias/upload`, formData).subscribe({
      next: (order) => {
        this.pedidos.update((orders) => [order, ...orders]);
        this.copySubmitMessage.set('Solicitud enviada correctamente. La revisaremos en el panel de administración.');
        this.copyNotes.set('');
        this.copySelectedPages.set('');
      },
      error: (error: HttpErrorResponse) => {
        const message = typeof error.error === 'string'
          ? error.error
          : error.error?.message;
        this.copySubmitError.set(
          typeof message === 'string' && message.trim()
            ? message
            : 'No se ha podido enviar la solicitud. Inténtalo de nuevo.'
        );
      },
    });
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
    const invalid = incoming.filter((file) => !allowed.includes(file.name.split('.').pop()?.toLowerCase() ?? ''));
    if (invalid.length > 0) {
      this.photoFormatError.set('Solo se aceptan fotografías JPG, JPEG, PNG y WEBP.');
    } else {
      this.photoFormatError.set('');
      this.photoFiles.update((files) => [...files, ...incoming]);
    }
  }

  protected removePhotoFile(index: number): void {
    this.photoFiles.update((files) => files.filter((_, fileIndex) => fileIndex !== index));
  }

  protected submitPhotoRequest(): void {
    if (!this.loggedUser()) {
      this.openLogin();
      return;
    }
    if (this.photoFiles().length === 0) return;

    this.photoSubmitMessage.set('');
    this.photoSubmitError.set('');
    const file = this.photoFiles()[0];
    const formData = new FormData();
    formData.append('idCliente', String(this.loggedUser()!.idUsuario));
    formData.append('tipoImpresion', this.photoType());
    formData.append('tamano', this.photoSize());
    formData.append('numeroCopias', String(Math.max(1, this.photoQuantity())));
    formData.append('archivo', file, file.name);
    this.http.post<Pedido>(`${API}/pedidos/fotografias/upload`, formData).subscribe({
      next: (order) => {
        this.pedidos.update((orders) => [order, ...orders]);
        this.photoSubmitMessage.set('Solicitud enviada correctamente. La revisaremos en el panel de administración.');
      },
      error: () => this.photoSubmitError.set('No se ha podido enviar la solicitud. Inténtalo de nuevo.'),
    });
  }
}
