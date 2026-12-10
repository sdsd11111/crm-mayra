// backend/src/services/BunnyStorageService.ts
import fs from 'fs';
import path from 'path';

export interface UploadFileOptions {
  ruc: string;
  year: number;
  category: string;
  fileName: string;
  fileBuffer: Buffer;
  contentType: string;
}

export interface BunnyUploadResult {
  bunnyPath: string;
  bunnyUrl: string;
  fileType: string;
  isLocalFallback: boolean;
}

/**
 * Servicio de Almacenamiento para la Bóveda Digital de Clientes.
 * Estructura de carpetas: /clientes/{ruc}/{anio}/{categoria}/{archivo}
 * 
 * Si las variables BUNNY_STORAGE_ZONE y BUNNY_API_KEY están presentes en .env,
 * realiza la subida directa a la API HTTP de Bunny.net Storage.
 * Si no están configuradas aún, opera con un almacenamiento local seguro en /uploads,
 * garantizando que el CRM funcione sin errores y permitiendo conectar Bunny.net en 1 segundo.
 */
export class BunnyStorageService {
  private static storageZone = process.env.BUNNY_STORAGE_ZONE || '';
  private static apiKey = process.env.BUNNY_STORAGE_API_KEY || process.env.BUNNY_API_KEY || '';
  private static pullZoneUrl = process.env.BUNNY_PULLZONE_URL || process.env.BUNNY_PULL_ZONE_URL || '';
  private static storageHost = process.env.BUNNY_STORAGE_HOST || 'storage.bunnycdn.com';

  /**
   * Sube un archivo a Bunny.net (o al fallback local seguro).
   */
  public static async uploadFile(options: UploadFileOptions): Promise<BunnyUploadResult> {
    const { ruc, year, category, fileName, fileBuffer, contentType } = options;

    // Normalizar ruta interna.
    // Se agrega un sufijo único para que dos archivos con el mismo nombre
    // (por ejemplo "declaracion.pdf" de enero y febrero) NO se sobrescriban.
    const cleanRuc = ruc.replace(/[^a-zA-Z0-9]/g, '');
    const rawCleanFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'archivo';
    const originalExt = path.extname(rawCleanFileName);
    const baseName = path.basename(rawCleanFileName, originalExt).slice(0, 80) || 'archivo';
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const cleanFileName = `${baseName}_${uniqueSuffix}${originalExt}`;
    const relativePath = `clientes/${cleanRuc}/boveda-digital/${year}/${category}/${cleanFileName}`;

    // Si tenemos las credenciales de Bunny.net configuradas
    if (this.storageZone && this.apiKey) {
      try {
        const uploadUrl = `https://${this.storageHost}/${this.storageZone}/${relativePath}`;
        const response = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            AccessKey: this.apiKey,
            'Content-Type': contentType || 'application/octet-stream',
          },
          body: new Uint8Array(fileBuffer),
        });

        if (!response.ok) {
          const errText = await response.text();
          throw new Error(`Error en Bunny.net API (${response.status}): ${errText}`);
        }

        const publicUrl = this.pullZoneUrl
          ? `${this.pullZoneUrl.replace(/\/$/, '')}/${relativePath}`
          : `https://${this.storageHost}/${this.storageZone}/${relativePath}`;

        return {
          bunnyPath: relativePath,
          bunnyUrl: publicUrl,
          fileType: path.extname(cleanFileName).replace('.', '').toLowerCase() || 'bin',
          isLocalFallback: false,
        };
      } catch (bunnyError) {
        console.error('⚠️ Fallo la subida a Bunny.net, activando fallback local:', bunnyError);
      }
    }

    // Fallback Local Seguro: backend/uploads/...
    // Usa la misma raíz que sirve Express en /uploads (backend/uploads),
    // tanto en desarrollo (src/services) como compilado (dist/services).
    const uploadsRoot = path.resolve(__dirname, '../../uploads');
    const uploadsDir = path.join(uploadsRoot, 'clientes', cleanRuc, 'boveda-digital', String(year), category);
    fs.mkdirSync(uploadsDir, { recursive: true });

    const localFilePath = path.join(uploadsDir, cleanFileName);
    fs.writeFileSync(localFilePath, fileBuffer);

    return {
      bunnyPath: relativePath,
      bunnyUrl: `/uploads/${relativePath}`,
      fileType: path.extname(cleanFileName).replace('.', '').toLowerCase() || 'bin',
      isLocalFallback: true,
    };
  }

  // ================================================================
  // MIS DOCUMENTOS — almacenamiento con carpetas espejo
  // ================================================================

  private static driveHasBunny(): boolean {
    return Boolean(this.storageZone && this.apiKey);
  }

  private static encodeObjectPath(relativePath: string): string {
    return relativePath
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
  }

  private static drivePublicUrl(relativePath: string): string {
    const encoded = this.encodeObjectPath(relativePath);
    if (this.driveHasBunny()) {
      return this.pullZoneUrl
        ? `${this.pullZoneUrl.replace(/\/$/, '')}/${encoded}`
        : `https://${this.storageHost}/${this.storageZone}/${encoded}`;
    }
    return `/uploads/${encoded}`;
  }

  /** Sanitiza un nombre de carpeta o archivo conservando tildes/ñ y espacios. */
  public static sanitizeDriveName(input: string, maxLength = 150): string {
    const clean = (input || '')
      .normalize('NFC')
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/g, '')
      .slice(0, maxLength)
      .trim();
    return clean || 'sin-nombre';
  }

  /**
   * Sube un archivo de "Mis Documentos" respetando la ruta de carpetas.
   * Ruta final en Bunny: mis-documentos/{Carpeta}/{Subcarpeta}/{archivo}
   */
  public static async uploadDriveFile(options: {
    folderPath: string;
    fileName: string;
    fileBuffer: Buffer;
    contentType: string;
  }): Promise<BunnyUploadResult> {
    const folder = options.folderPath
      .split('/')
      .map((s) => this.sanitizeDriveName(s))
      .filter(Boolean)
      .join('/');
    const safeName = this.sanitizeDriveName(options.fileName, 200);
    const relativePath = `mis-documentos/${folder ? `${folder}/` : ''}${safeName}`;
    const extension = path.extname(safeName).replace('.', '').toLowerCase() || 'bin';

    if (this.driveHasBunny()) {
      const uploadUrl = `https://${this.storageHost}/${this.storageZone}/${this.encodeObjectPath(relativePath)}`;
      const response = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          AccessKey: this.apiKey,
          'Content-Type': options.contentType || 'application/octet-stream',
        },
        body: new Uint8Array(options.fileBuffer),
      });
      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`Bunny.net (${response.status}): ${errText.slice(0, 200)}`);
      }
      return {
        bunnyPath: relativePath,
        bunnyUrl: this.drivePublicUrl(relativePath),
        fileType: extension,
        isLocalFallback: false,
      };
    }

    const uploadsRoot = path.resolve(__dirname, '../../uploads');
    const localDir = path.join(uploadsRoot, 'mis-documentos', folder);
    fs.mkdirSync(localDir, { recursive: true });
    fs.writeFileSync(path.join(localDir, safeName), options.fileBuffer);
    return {
      bunnyPath: relativePath,
      bunnyUrl: this.drivePublicUrl(relativePath),
      fileType: extension,
      isLocalFallback: true,
    };
  }

  /** Crea la carpeta física en Bunny (marcador .keep) para que se vea aunque esté vacía. */
  public static async ensureDriveFolder(folderPath: string): Promise<void> {
    await this.uploadDriveFile({
      folderPath,
      fileName: '.keep',
      fileBuffer: Buffer.alloc(0),
      contentType: 'application/octet-stream',
    });
  }

  /** Mueve un objeto (copia + borra) dentro de la misma zona. */
  public static async moveDriveObject(fromPath: string, toPath: string): Promise<void> {
    if (this.driveHasBunny()) {
      const fromUrl = `https://${this.storageHost}/${this.storageZone}/${this.encodeObjectPath(fromPath)}`;
      const toUrl = `https://${this.storageHost}/${this.storageZone}/${this.encodeObjectPath(toPath)}`;
      const res = await fetch(fromUrl, { headers: { AccessKey: this.apiKey } });
      if (!res.ok || !res.body) {
        throw new Error(`No se pudo leer el archivo origen (${res.status}).`);
      }
      const put = await fetch(toUrl, {
        method: 'PUT',
        headers: { AccessKey: this.apiKey, 'Content-Type': res.headers.get('content-type') || 'application/octet-stream' },
        body: res.body,
        duplex: 'half',
      } as any);
      if (!put.ok) throw new Error(`No se pudo escribir el destino (${put.status}).`);
      await this.deleteDriveObject(fromPath);
      return;
    }

    const uploadsRoot = path.resolve(__dirname, '../../uploads');
    const fromLocal = path.join(uploadsRoot, fromPath);
    const toLocal = path.join(uploadsRoot, toPath);
    fs.mkdirSync(path.dirname(toLocal), { recursive: true });
    fs.renameSync(fromLocal, toLocal);
  }

  /** Borra un objeto (definitivo). */
  public static async deleteDriveObject(relativePath: string): Promise<void> {
    if (this.driveHasBunny()) {
      const url = `https://${this.storageHost}/${this.storageZone}/${this.encodeObjectPath(relativePath)}`;
      const res = await fetch(url, { method: 'DELETE', headers: { AccessKey: this.apiKey } });
      if (!res.ok && res.status !== 404) {
        throw new Error(`No se pudo borrar el archivo (${res.status}).`);
      }
      return;
    }
    const local = path.resolve(__dirname, '../../uploads', relativePath);
    if (fs.existsSync(local)) fs.unlinkSync(local);
  }

  /** Elimina la carpeta física solo si quedó completamente vacía. */
  public static async deleteDriveFolderIfEmpty(relativePath: string): Promise<void> {
    if (this.driveHasBunny()) {
      const listUrl = `https://${this.storageHost}/${this.storageZone}/${this.encodeObjectPath(relativePath)}/`;
      const listed = await fetch(listUrl, { headers: { AccessKey: this.apiKey } });
      if (!listed.ok) return;
      const entries = await listed.json().catch(() => null);
      if (!Array.isArray(entries) || entries.length > 0) return;
      const del = await fetch(listUrl, { method: 'DELETE', headers: { AccessKey: this.apiKey } });
      if (!del.ok && del.status !== 404) {
        throw new Error(`No se pudo borrar la carpeta vacía (${del.status}).`);
      }
      return;
    }
    const local = path.resolve(__dirname, '../../uploads', relativePath);
    if (fs.existsSync(local)) {
      const entries = fs.readdirSync(local);
      if (entries.length === 0) fs.rmdirSync(local);
    }
  }

  /** URL pública para descargar/previsualizar (Bunny o fallback local). */
  public static driveUrlFor(relativePath: string): string {
    return this.drivePublicUrl(relativePath);
  }

  /**
   * Sube un archivo multimedia de WhatsApp a Bunny.net (o fallback local).
   * Estructura jerárquica por cliente:
   * Si tiene identificador/RUC: clientes/{clientIdentifier}/chat-media/{timestamp}_{fileName}
   * Si es prospecto/teléfono: clientes/{phone}/chat-media/{timestamp}_{fileName}
   */
  public static async uploadWhatsappMedia({
    phone,
    clientIdentifier,
    fileName,
    fileBuffer,
    contentType,
  }: {
    phone: string;
    clientIdentifier?: string | null;
    fileName: string;
    fileBuffer: Buffer;
    contentType: string;
  }): Promise<{ bunnyUrl: string; bunnyPath: string }> {
    const cleanPhone = phone.replace(/\D/g, '');
    const folderKey = (clientIdentifier || cleanPhone).replace(/[^a-zA-Z0-9_-]/g, '_');
    const cleanFileName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const relativePath = `clientes/${folderKey}/chat-media/${Date.now()}_${cleanFileName}`;

    if (this.storageZone && this.apiKey) {
      try {
        const uploadUrl = `https://${this.storageHost}/${this.storageZone}/${relativePath}`;
        const response = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            AccessKey: this.apiKey,
            'Content-Type': contentType || 'application/octet-stream',
          },
          body: new Uint8Array(fileBuffer),
        });

        if (response.ok) {
          const publicUrl = this.pullZoneUrl
            ? `${this.pullZoneUrl.replace(/\/$/, '')}/${relativePath}`
            : `https://${this.storageHost}/${this.storageZone}/${relativePath}`;
          return { bunnyUrl: publicUrl, bunnyPath: relativePath };
        }
      } catch (err) {
        console.error('Error subiendo whatsapp-media a Bunny.net:', err);
      }
    }

    // Fallback local seguro (misma raíz que sirve Express en /uploads)
    const uploadsRoot = path.resolve(__dirname, '../../uploads');
    const uploadsDir = path.join(uploadsRoot, 'clientes', folderKey, 'chat-media');
    fs.mkdirSync(uploadsDir, { recursive: true });
    const localPath = path.join(uploadsDir, cleanFileName);
    fs.writeFileSync(localPath, fileBuffer);

    return {
      bunnyUrl: `/uploads/${relativePath}`,
      bunnyPath: relativePath,
    };
  }
}

