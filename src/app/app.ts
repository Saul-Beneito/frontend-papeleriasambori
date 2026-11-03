import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe, isPlatformBrowser } from '@angular/common';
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
  numeroPaginas?: number;
  numeroCopias?: number;
  nombreArchivo?: string;
  observaciones?: string;
  tamano?: string;
  acabado?: string;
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

@Component({
  imports: [DatePipe, DecimalPipe],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App implements OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly platformId = inject(PLATFORM_ID);
  private heroCarouselTimer?: number;
  protected readonly heroSlide = signal(0);
  protected readonly heroImages = ['/tienda-2.png', '/tienda-3.png', '/tienda-1.png'];
  protected readonly isCopiesPage = signal(false);
  protected readonly isPhotosPage = signal(false);
  protected readonly isPrivacyPage = signal(false);
  protected readonly isBooksPage = signal(false);
  protected readonly isProductsPage = signal(false);
  protected readonly isCartPage = signal(false);
  protected readonly isAccountPage = signal(false);
  protected readonly isLoginPage = signal(false);
  protected readonly isRegistering = signal(false);
  protected readonly isUnauthenticatedOrderModalOpen = signal(false);
  protected readonly isAdminPanel = signal(false);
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
  protected readonly adminTab = signal<'books' | 'pending' | 'completed' | 'users'>('pending');
  protected readonly usuarios = signal<Usuario[]>([]);
  protected readonly orderSearch = signal('');
  protected readonly pendingOrders = computed(() =>
    this.pedidos().filter((pedido) => !['LISTO', 'ACABADO', 'TERMINADO', 'ENTREGADO'].includes(pedido.estado.toUpperCase()))
  );
  protected readonly completedOrders = computed(() =>
    this.pedidos().filter((pedido) => ['LISTO', 'ACABADO', 'TERMINADO', 'ENTREGADO'].includes(pedido.estado.toUpperCase()))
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

  constructor() {
    if (isPlatformBrowser(this.platformId)) {
      this.heroCarouselTimer = window.setInterval(() => this.nextHeroSlide(), 5000);
    }
  }

  ngOnDestroy(): void {
    if (this.heroCarouselTimer !== undefined) {
      window.clearInterval(this.heroCarouselTimer);
    }
  }

  protected nextHeroSlide(): void {
    this.heroSlide.update((slide) => (slide + 1) % this.heroImages.length);
  }

  protected openBooks(): void {
    this.requestMessage.set('');
    this.isCartPage.set(false);
    this.isAccountPage.set(false);
    this.isCopiesPage.set(false);
    this.isPhotosPage.set(false);
    this.isProductsPage.set(false);
    this.isPrivacyPage.set(false);
    this.isBooksPage.set(true);
    setTimeout(() => this.searchBooks());
  }

  protected goHome(): void {
    this.isCopiesPage.set(false);
    this.isPhotosPage.set(false);
    this.isPrivacyPage.set(false);
    this.isBooksPage.set(false);
    this.isProductsPage.set(false);
    this.isCartPage.set(false);
    this.isAccountPage.set(false);
    this.isLoginPage.set(false);
    this.isAdminPanel.set(false);
  }

  protected openLogin(): void {
    this.loginError.set('');
    this.isRegistering.set(false);
    this.isLoginPage.set(true);
    this.isAdminPanel.set(false);
    this.isCopiesPage.set(false);
    this.isPhotosPage.set(false);
    this.isPrivacyPage.set(false);
    this.isBooksPage.set(false);
    this.isProductsPage.set(false);
    this.isCartPage.set(false);
    this.isAccountPage.set(false);
  }

  protected openCart(): void {
    if (!this.loggedUser()) {
      this.openLogin();
      return;
    }

    this.cartError.set('');
    this.cartLoading.set(true);
    this.isCopiesPage.set(false);
    this.isPhotosPage.set(false);
    this.isPrivacyPage.set(false);
    this.isBooksPage.set(false);
    this.isProductsPage.set(false);
    this.isCartPage.set(true);
    this.isAccountPage.set(false);
    this.isLoginPage.set(false);
    this.http.get<Pedido[]>(`http://localhost:8080/api/pedidos/cliente/${this.loggedUser()!.idUsuario}`)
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
    this.isCopiesPage.set(false);
    this.isPhotosPage.set(false);
    this.isPrivacyPage.set(false);
    this.isBooksPage.set(false);
    this.isProductsPage.set(false);
    this.isCartPage.set(false);
    this.isAccountPage.set(true);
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

    this.http.put<Usuario>(`http://localhost:8080/api/usuarios/${user.idUsuario}`, {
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
    this.isLoginPage.set(true);
    this.isAdminPanel.set(false);
    this.isCopiesPage.set(false);
    this.isPhotosPage.set(false);
    this.isPrivacyPage.set(false);
    this.isBooksPage.set(false);
    this.isProductsPage.set(false);
    this.isCartPage.set(false);
    this.isAccountPage.set(false);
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

    this.http.post<Usuario>('http://localhost:8080/api/usuarios', {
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
          : 'No se ha podido crear la cuenta. Inténtalo de nuevo.');
      },
    });
  }

  protected verifyEmail(): void {
    this.registerError.set('');
    this.http.post('http://localhost:8080/api/usuarios/verificar-email', {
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
    this.http.post<Usuario>('http://localhost:8080/api/usuarios/login', {
      email: this.loginIdentifier().trim(),
      password: this.loginPassword(),
    }).subscribe({
      next: (user) => {
        this.loggedUser.set(user);
        this.isLoginPage.set(false);
        if (user.rol === 'ADMIN') {
          this.isAdminPanel.set(true);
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
    this.loggedUser.set(null);
    this.pedidos.set([]);
    this.isAdminPanel.set(false);
    this.goHome();
  }

  private loadCustomerOrders(): void {
    const user = this.loggedUser();
    if (!user) {
      return;
    }

    this.http.get<Pedido[]>(`http://localhost:8080/api/pedidos/cliente/${user.idUsuario}`).subscribe({
      next: (orders) => this.pedidos.set(orders),
      error: () => this.pedidos.set([]),
    });
  }

  protected loadAdminData(): void {
    this.adminError.set('');
    this.http.get<Pedido[]>('http://localhost:8080/api/pedidos').subscribe({
      next: (pedidos) => this.pedidos.set(pedidos),
      error: () => this.adminError.set('No se han podido cargar los pedidos.'),
    });
    this.http.get<Usuario[]>('http://localhost:8080/api/usuarios').subscribe({
      next: (usuarios) => {
        this.usuarios.set(usuarios.filter((usuario) => usuario.rol.toUpperCase() !== 'ADMIN'));
        this.userNames.set(Object.fromEntries(usuarios.map((usuario) => [usuario.idUsuario, usuario.nombre])));
      },
      error: () => this.adminError.set('No se han podido cargar los usuarios registrados.'),
    });
  }

  protected toggleUserBlock(usuario: Usuario): void {
    this.adminError.set('');
    this.http.patch<Usuario>(`http://localhost:8080/api/usuarios/${usuario.idUsuario}/bloqueo`, {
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

  protected orderDetails(pedido: Pedido): DetallesPedido {
    try {
      return JSON.parse(pedido.detallesPedido) as DetallesPedido;
    } catch {
      return {};
    }
  }

  protected markOrderAsFinished(pedido: Pedido): void {
    this.adminError.set('');
    this.http.patch<Pedido>(`http://localhost:8080/api/pedidos/${pedido.idPedido}/estado`, {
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
    window.open(`http://localhost:8080/api/pedidos/${pedido.idPedido}/archivo`, '_blank', 'noopener');
  }

  protected cancelOrder(pedido: Pedido): void {
    this.cartError.set('');
    this.http.patch<Pedido>(`http://localhost:8080/api/pedidos/${pedido.idPedido}/estado`, {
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
    this.http.delete<void>(`http://localhost:8080/api/pedidos/${pedido.idPedido}`).subscribe({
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

    this.http.post<Producto>('http://localhost:8080/api/productos', {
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
    this.isBooksPage.set(false);
    this.isPhotosPage.set(false);
    this.isProductsPage.set(false);
    this.isCartPage.set(false);
    this.isAccountPage.set(false);
    this.isPrivacyPage.set(false);
    this.isCopiesPage.set(true);
  }

  protected openPhotos(): void {
    this.isBooksPage.set(false);
    this.isCopiesPage.set(false);
    this.isProductsPage.set(false);
    this.isCartPage.set(false);
    this.isAccountPage.set(false);
    this.isPrivacyPage.set(false);
    this.isPhotosPage.set(true);
  }

  protected openProducts(): void {
    this.isCopiesPage.set(false);
    this.isPhotosPage.set(false);
    this.isPrivacyPage.set(false);
    this.isBooksPage.set(false);
    this.isCartPage.set(false);
    this.isAccountPage.set(false);
    this.isProductsPage.set(true);
    setTimeout(() => this.searchProducts());
  }

  protected openPrivacy(): void {
    this.isCopiesPage.set(false);
    this.isPhotosPage.set(false);
    this.isBooksPage.set(false);
    this.isProductsPage.set(false);
    this.isCartPage.set(false);
    this.isAccountPage.set(false);
    this.isPrivacyPage.set(true);
  }

  protected searchBooks(): void {
    this.loading.set(true);
    this.error.set('');
    const termino = encodeURIComponent(this.searchTerm().trim());
    this.http.get<Producto[]>(`http://localhost:8080/api/productos/buscar-libros?termino=${termino}`)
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
    this.http.get<Producto[]>(`http://localhost:8080/api/productos${query ? `?${query}` : ''}`)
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
    this.http.post<Pedido>('http://localhost:8080/api/pedidos/compra', {
      idCliente: this.loggedUser()!.idUsuario,
      items: [{ idProducto: product.idProducto, nombre: product.nombre, cantidad: 1, precioUnitario: product.precio }],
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
    this.http.post<Pedido>('http://localhost:8080/api/pedidos/libros', {
      idCliente: clienteId,
      titulo: book.nombre,
      autor: book.autor ?? '',
      isbn: book.isbn ?? '',
      precioEstimado: book.precio,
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
  protected readonly copyColour = signal('color');
  protected readonly copySides = signal('1');
  protected readonly copyOrientation = signal('vertical');
  protected readonly copyDocumentType = signal('documento');
  protected readonly slidesPerPage = signal('1');
  protected readonly copyBinding = signal('ninguno');
  protected readonly copyNotes = signal('');
  protected readonly copySubmitMessage = signal('');
  protected readonly copySubmitError = signal('');
  protected readonly acceptedCopyFormats = '.pdf,.doc,.docx,.jpg,.jpeg,.png';
  protected readonly photoFiles = signal<File[]>([]);
  protected readonly photoFormatError = signal('');
  protected readonly photoSize = signal('10x15');
  protected readonly photoFinish = signal('mate');
  protected readonly photoQuantity = signal(1);
  protected readonly photoSubmitMessage = signal('');
  protected readonly photoSubmitError = signal('');
  protected readonly acceptedPhotoFormats = '.jpg,.jpeg,.png,.webp';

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
    const allowed = ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png'];
    const incoming = Array.from(fileList);
    const invalid = incoming.filter((file) => !allowed.includes(file.name.split('.').pop()?.toLowerCase() ?? ''));
    if (invalid.length > 0) {
      this.copyFormatError.set('Solo se aceptan archivos PDF, DOC, DOCX, JPG y PNG.');
    } else {
      this.copyFormatError.set('');
      this.copyFiles.update((files) => [...files, ...incoming]);
    }
  }

  protected removeCopyFile(index: number): void {
    this.copyFiles.update((files) => files.filter((_, fileIndex) => fileIndex !== index));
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
    const file = this.copyFiles()[0];
    const formData = new FormData();
    formData.append('idCliente', String(this.loggedUser()!.idUsuario));
    formData.append('tipoFotocopia', this.copyColour() === 'color' ? 'Color' : 'Blanco y negro');
    formData.append('numeroPaginas', '1');
    formData.append('numeroCopias', '1');
    const configuration = [
      `Tamaño: ${this.copySize()}`,
      `Caras: ${this.copySides() === '2' ? '2 caras' : '1 cara'}`,
      `Orientación: ${this.copyOrientation()}`,
      `Tipo: ${this.copyDocumentType() === 'diapositivas' ? `Diapositivas (${this.slidesPerPage()} por página)` : 'Documento'}`,
      `Encuadernado: ${this.copyBinding() === 'ninguno' ? 'Sin encuadernar' : `Con ${this.copyBinding()}`}`,
    ].join(' · ');
    const notes = this.copyNotes().trim();
    formData.append('notas', notes ? `${configuration} · ${notes}` : configuration);
    formData.append('archivo', file, file.name);
    this.http.post<Pedido>('http://localhost:8080/api/pedidos/fotocopias/upload', formData).subscribe({
      next: (order) => {
        this.pedidos.update((orders) => [order, ...orders]);
        this.copySubmitMessage.set('Solicitud enviada correctamente. La revisaremos en el panel de administración.');
        this.copyNotes.set('');
      },
      error: () => this.copySubmitError.set('No se ha podido enviar la solicitud. Inténtalo de nuevo.'),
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
    formData.append('tamano', this.photoSize());
    formData.append('acabado', this.photoFinish());
    formData.append('numeroCopias', String(Math.max(1, this.photoQuantity())));
    formData.append('archivo', file, file.name);
    this.http.post<Pedido>('http://localhost:8080/api/pedidos/fotografias/upload', formData).subscribe({
      next: (order) => {
        this.pedidos.update((orders) => [order, ...orders]);
        this.photoSubmitMessage.set('Solicitud enviada correctamente. La revisaremos en el panel de administración.');
      },
      error: () => this.photoSubmitError.set('No se ha podido enviar la solicitud. Inténtalo de nuevo.'),
    });
  }
}
