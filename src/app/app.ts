import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';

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

@Component({
  imports: [DecimalPipe],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  private readonly http = inject(HttpClient);
  protected readonly isCopiesPage = signal(false);
  protected readonly isPrivacyPage = signal(false);
  protected readonly isBooksPage = signal(false);
  protected readonly books = signal<Producto[]>([]);
  protected readonly searchTerm = signal('');
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly requestMessage = signal('');

  protected openBooks(): void {
    this.requestMessage.set('');
    this.isCopiesPage.set(false);
    this.isPrivacyPage.set(false);
    this.isBooksPage.set(true);
    setTimeout(() => this.searchBooks());
  }

  protected goHome(): void {
    this.isCopiesPage.set(false);
    this.isPrivacyPage.set(false);
    this.isBooksPage.set(false);
  }

  protected openCopies(): void {
    this.isBooksPage.set(false);
    this.isPrivacyPage.set(false);
    this.isCopiesPage.set(true);
  }

  protected openPrivacy(): void {
    this.isCopiesPage.set(false);
    this.isBooksPage.set(false);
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

  protected requestBook(book: Producto): void {
    this.requestMessage.set(`Has seleccionado «${book.nombre}». La reserva estará disponible próximamente.`);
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
  protected readonly acceptedCopyFormats = '.pdf,.doc,.docx,.jpg,.jpeg,.png';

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
}
