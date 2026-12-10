// backend/src/routes/docDrive.ts
// "Mis Documentos" — explorador personal de Mayra (carpetas espejo en Bunny).
import { Router, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { prisma } from '../lib/prisma';
import { authenticateToken, requireRole } from '../middleware/auth';
import { BunnyStorageService } from '../services/BunnyStorageService';

const router = Router();
router.use(authenticateToken, requireRole(['ADMIN_MAYRA']));

const ROOT = 'mis-documentos';
const TRASH = '_Papelera';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024, files: 20 },
});

function owner(req: Request): number {
  return req.user!.id;
}

function sanitizeName(input: string, max = 150): string {
  return BunnyStorageService.sanitizeDriveName(input, max);
}

function joinPath(...parts: Array<string | null | undefined>): string {
  return parts.filter((p) => p && String(p).trim()).join('/');
}

async function getFolderPath(folderId: number | null, ownerId: number): Promise<string> {
  const parts: string[] = [];
  let current = folderId;
  let guard = 0;
  while (current && guard < 60) {
    guard++;
    const folder = await prisma.docFolder.findFirst({
      where: { id: current, ownerId, deletedAt: null },
      select: { id: true, name: true, parentId: true },
    });
    if (!folder) break;
    parts.unshift(folder.name);
    current = folder.parentId;
  }
  return parts.join('/');
}

async function getBreadcrumbs(folderId: number | null, ownerId: number) {
  const chain: Array<{ id: number; name: string }> = [];
  let current = folderId;
  let guard = 0;
  while (current && guard < 60) {
    guard++;
    const folder = await prisma.docFolder.findFirst({
      where: { id: current, ownerId, deletedAt: null },
      select: { id: true, name: true, parentId: true },
    });
    if (!folder) break;
    chain.unshift({ id: folder.id, name: folder.name });
    current = folder.parentId;
  }
  return [{ id: null as number | null, name: 'Inicio' }, ...chain];
}

async function assertFolder(folderId: number | null, ownerId: number) {
  if (!folderId) return null;
  const folder = await prisma.docFolder.findFirst({
    where: { id: folderId, ownerId, deletedAt: null },
  });
  if (!folder) throw new Error('La carpeta no existe o no tienes acceso.');
  return folder;
}

async function uniqueFileName(ownerId: number, folderId: number | null, desired: string): Promise<string> {
  const ext = path.extname(desired);
  const base = path.basename(desired, ext);
  let candidate = desired;
  let i = 2;
  while (
    await prisma.docFile.findFirst({
      where: { ownerId, folderId, name: candidate, deletedAt: null },
      select: { id: true },
    })
  ) {
    candidate = `${base} (${i})${ext}`;
    i++;
    if (i > 999) break;
  }
  return candidate;
}

async function collectSubtree(ownerId: number, rootId: number): Promise<Array<{ id: number; name: string; parentId: number | null }>> {
  const all = await prisma.docFolder.findMany({
    where: { ownerId, deletedAt: null },
    select: { id: true, name: true, parentId: true },
  });
  const result: typeof all = [];
  const stack = [rootId];
  const seen = new Set<number>();
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const folder = all.find((f) => f.id === id);
    if (!folder) continue;
    result.push(folder);
    for (const child of all) {
      if (child.parentId === id) stack.push(child.id);
    }
  }
  return result;
}

function normalize(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = tmp;
    }
  }
  return prev[b.length];
}

// ────────────────────────────────────────────────────────────────────────────
// Árbol y listados
// ────────────────────────────────────────────────────────────────────────────
router.get('/tree', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const folders = await prisma.docFolder.findMany({
      where: { ownerId, deletedAt: null },
      select: { id: true, name: true, parentId: true },
      orderBy: { name: 'asc' },
    });
    const counts = await prisma.docFile.groupBy({
      by: ['folderId'],
      where: { ownerId, deletedAt: null },
      _count: { _all: true },
    });
    const countMap = new Map<number | null, number>();
    for (const row of counts) countMap.set(row.folderId, row._count._all);
    res.json({
      success: true,
      data: {
        folders,
        counts: Object.fromEntries(Array.from(countMap.entries()).map(([k, v]) => [String(k), v])),
      },
    });
  } catch (error: any) {
    console.error('doc-drive tree:', error);
    res.status(500).json({ success: false, message: 'No se pudo cargar el árbol de carpetas.' });
  }
});

router.get('/items', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const view = String(req.query.view || 'home');
    const rawFolderId = req.query.folderId;
    const folderId = rawFolderId === undefined || rawFolderId === '' || rawFolderId === 'null' || rawFolderId === 'home'
      ? null
      : parseInt(String(rawFolderId), 10);

    if (view !== 'home') {
      const where: any = { ownerId, deletedAt: view === 'trash' ? { not: null } : null };
      if (view === 'images') where.mimeType = { startsWith: 'image/' };
      if (view === 'docs') {
        where.OR = [
          { mimeType: { contains: 'pdf' } },
          { mimeType: { contains: 'word' } },
          { mimeType: { contains: 'sheet' } },
          { mimeType: { startsWith: 'text/' } },
          { extension: { in: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'txt'] } },
        ];
      }
      if (view === 'recent') {
        const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        where.createdAt = { gte: since };
      }

      const files = await prisma.docFile.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 1000,
      });
      const folders = await prisma.docFolder.findMany({
        where: { ownerId, deletedAt: null },
        select: { id: true, name: true, parentId: true },
      });
      const pathMap = new Map<number, string>();
      const byId = new Map(folders.map((f) => [f.id, f]));
      for (const folder of folders) {
        const parts: string[] = [];
        let current: typeof folder | undefined = folder;
        let guard = 0;
        while (current && guard < 60) {
          guard++;
          parts.unshift(current.name);
          current = current.parentId ? byId.get(current.parentId) : undefined;
        }
        pathMap.set(folder.id, parts.join('/'));
      }
      res.json({
        success: true,
        data: {
          view,
          folder: null,
          breadcrumbs: [{ id: null, name: 'Inicio' }],
          folders: [],
          files: files.map((f) => ({ ...f, folderPath: f.folderId ? pathMap.get(f.folderId) || '' : '' })),
        },
      });
      return;
    }

    const folder = await assertFolder(folderId, ownerId);
    const [folders, files] = await Promise.all([
      prisma.docFolder.findMany({
        where: { ownerId, parentId: folderId, deletedAt: null },
        orderBy: { name: 'asc' },
      }),
      prisma.docFile.findMany({
        where: { ownerId, folderId, deletedAt: null },
        orderBy: [{ extension: 'asc' }, { name: 'asc' }],
      }),
    ]);
    const breadcrumbs = await getBreadcrumbs(folderId, ownerId);
    res.json({
      success: true,
      data: {
        view: 'home',
        folder,
        breadcrumbs,
        folders,
        files: files.map((f) => ({ ...f, folderPath: breadcrumbs.slice(1).map((b) => b.name).join('/') })),
      },
    });
  } catch (error: any) {
    console.error('doc-drive items:', error);
    res.status(400).json({ success: false, message: error.message || 'No se pudo cargar la carpeta.' });
  }
});

router.get('/search', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const qRaw = String(req.query.q || '').trim();
    if (!qRaw) {
      res.json({ success: true, data: { folders: [], files: [] } });
      return;
    }
    const q = normalize(qRaw);
    const tokens = q.split(/\s+/).filter(Boolean);

    const [folders, files] = await Promise.all([
      prisma.docFolder.findMany({ where: { ownerId, deletedAt: null }, select: { id: true, name: true, parentId: true } }),
      prisma.docFile.findMany({ where: { ownerId, deletedAt: null }, take: 5000, orderBy: { createdAt: 'desc' } }),
    ]);

    const byId = new Map(folders.map((f) => [f.id, f]));
    const pathMap = new Map<number, string>();
    for (const folder of folders) {
      const parts: string[] = [];
      let current: typeof folder | undefined = folder;
      let guard = 0;
      while (current && guard < 60) {
        guard++;
        parts.unshift(current.name);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
      pathMap.set(folder.id, parts.join('/'));
    }

    const folderMatches = folders
      .map((folder) => {
        const name = normalize(folder.name);
        const fullPath = normalize(pathMap.get(folder.id) || folder.name);
        let score = 0;
        if (name === q) score = 200;
        else if (name.startsWith(q)) score = 150;
        else if (name.includes(q)) score = 100;
        else if (fullPath.includes(q)) score = 60;
        else if (tokens.length && tokens.every((t) => name.includes(t) || fullPath.includes(t))) score = 40;
        return { folder, score, path: pathMap.get(folder.id) || '' };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 100);

    const fileMatches = files
      .map((file) => {
        const name = normalize(file.name);
        const folderPath = normalize(file.folderId ? pathMap.get(file.folderId) || '' : '');
        let score = 0;
        if (name === q) score = 220;
        else if (name.startsWith(q)) score = 170;
        else if (name.includes(q)) score = 120;
        else if (folderPath.includes(q)) score = 70;
        else if (tokens.length && tokens.every((t) => name.includes(t) || folderPath.includes(t))) score = 50;
        else if (q.length >= 4) {
          const words = name.replace(/\.[a-z0-9]+$/, '').split(/[\s._-]+/).filter(Boolean);
          if (words.some((w) => Math.abs(w.length - q.length) <= 2 && levenshtein(w, q) <= 1)) score = 25;
        }
        return { file, score, folderPath: file.folderId ? pathMap.get(file.folderId) || '' : '' };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || new Date(b.file.createdAt).getTime() - new Date(a.file.createdAt).getTime())
      .slice(0, 200);

    res.json({
      success: true,
      data: {
        folders: folderMatches.map((x) => ({ ...x.folder, path: x.path })),
        files: fileMatches.map((x) => ({ ...x.file, folderPath: x.folderPath })),
      },
    });
  } catch (error: any) {
    console.error('doc-drive search:', error);
    res.status(500).json({ success: false, message: 'No se pudo completar la búsqueda.' });
  }
});

// ────────────────────────────────────────────────────────────────────────────
// Carpetas
// ────────────────────────────────────────────────────────────────────────────
router.post('/folders', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const rawParentId = req.body?.parentId;
    const parentId = rawParentId === undefined || rawParentId === null || rawParentId === '' || rawParentId === 'null'
      ? null
      : parseInt(String(rawParentId), 10);
    const name = sanitizeName(String(req.body?.name || ''), 150);
    if (!name) {
      res.status(400).json({ success: false, message: 'El nombre de la carpeta es obligatorio.' });
      return;
    }
    await assertFolder(parentId, ownerId);
    const exists = await prisma.docFolder.findFirst({ where: { ownerId, parentId, name, deletedAt: null } });
    if (exists) {
      res.status(409).json({ success: false, message: 'Ya existe una carpeta con ese nombre aquí.' });
      return;
    }
    const folder = await prisma.docFolder.create({ data: { ownerId, parentId, name } });

    let warning: string | null = null;
    try {
      const parentPath = await getFolderPath(parentId, ownerId);
      await BunnyStorageService.ensureDriveFolder(joinPath(parentPath, name));
    } catch (e: any) {
      warning = 'La carpeta se creó en el CRM, pero no se pudo reflejar en Bunny todavía.';
      console.error('ensureDriveFolder:', e);
    }
    res.status(201).json({ success: true, data: folder, warning });
  } catch (error: any) {
    console.error('doc-drive create folder:', error);
    res.status(400).json({ success: false, message: error.message || 'No se pudo crear la carpeta.' });
  }
});

router.patch('/folders/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const id = parseInt(req.params.id as string, 10);
    const current = await prisma.docFolder.findFirst({ where: { id, ownerId, deletedAt: null } });
    if (!current) {
      res.status(404).json({ success: false, message: 'Carpeta no encontrada.' });
      return;
    }

    const hasName = req.body?.name !== undefined;
    const hasParent = req.body?.parentId !== undefined;
    if (!hasName && !hasParent) {
      res.status(400).json({ success: false, message: 'Nada que actualizar.' });
      return;
    }

    const newName = hasName ? sanitizeName(String(req.body.name), 150) : current.name;
    if (!newName) {
      res.status(400).json({ success: false, message: 'Nombre inválido.' });
      return;
    }
    let newParentId = current.parentId;
    if (hasParent) {
      const raw = req.body.parentId;
      newParentId = raw === null || raw === '' || raw === 'null' ? null : parseInt(String(raw), 10);
    }
    if (newParentId === id) {
      res.status(400).json({ success: false, message: 'No puedes mover una carpeta dentro de sí misma.' });
      return;
    }
    await assertFolder(newParentId, ownerId);

    // Evitar ciclos: el nuevo padre no puede ser descendiente.
    if (newParentId) {
      const subtree = await collectSubtree(ownerId, id);
      if (subtree.some((f) => f.id === newParentId)) {
        res.status(400).json({ success: false, message: 'No puedes mover una carpeta dentro de una subcarpeta suya.' });
        return;
      }
    }

    const duplicate = await prisma.docFolder.findFirst({
      where: { ownerId, parentId: newParentId, name: newName, deletedAt: null, id: { not: id } },
    });
    if (duplicate) {
      res.status(409).json({ success: false, message: 'Ya existe una carpeta con ese nombre en el destino.' });
      return;
    }

    const oldPath = await getFolderPath(id, ownerId);
    const oldParentPath = await getFolderPath(current.parentId, ownerId);
    const newParentPath = await getFolderPath(newParentId, ownerId);
    const newPath = joinPath(newParentPath, newName);
    const pathChanged = oldPath !== newPath;

    const moved: Array<{ from: string; to: string }> = [];
    if (pathChanged) {
      const subtree = await collectSubtree(ownerId, id);
      const subtreeIds = subtree.map((f) => f.id);
      const files = await prisma.docFile.findMany({
        where: { ownerId, folderId: { in: subtreeIds }, deletedAt: null },
      });
      const oldFolderPaths: string[] = [];
      try {
        for (const file of files) {
          const relative = file.storagePath.startsWith(`${ROOT}/`)
            ? file.storagePath.slice(ROOT.length + 1)
            : file.storagePath;
          const suffix = relative.startsWith(`${oldPath}/`) ? relative.slice(oldPath.length + 1) : path.basename(relative);
          const newRelative = joinPath(ROOT, newPath, suffix);
          await BunnyStorageService.moveDriveObject(file.storagePath, newRelative);
          moved.push({ from: file.storagePath, to: newRelative });
          await prisma.docFile.update({
            where: { id: file.id },
            data: { storagePath: newRelative, url: BunnyStorageService.driveUrlFor(newRelative) },
          });
        }
        // Mover los marcadores .keep de toda la jerarquía (carpetas vacías incluidas)
        for (const folder of subtree) {
          const currentFolderPath = await getFolderPath(folder.id, ownerId);
          oldFolderPaths.push(currentFolderPath);
          const suffixPath = currentFolderPath === oldPath ? '' : currentFolderPath.slice(oldPath.length + 1);
          const targetFolderPath = joinPath(newPath, suffixPath);
          try {
            await BunnyStorageService.moveDriveObject(
              joinPath(ROOT, currentFolderPath, '.keep'),
              joinPath(ROOT, targetFolderPath, '.keep'),
            );
          } catch {
            /* la carpeta puede no tener marcador */
          }
        }
        // Limpiar directorios viejos que quedaron vacíos (más profundos primero)
        for (const oldFolderPath of oldFolderPaths.sort((a, b) => b.length - a.length)) {
          try {
            await BunnyStorageService.deleteDriveFolderIfEmpty(joinPath(ROOT, oldFolderPath));
          } catch {
            /* best effort */
          }
        }
      } catch (e: any) {
        // Rollback de lo que alcanzó a moverse
        for (const item of moved.reverse()) {
          try { await BunnyStorageService.moveDriveObject(item.to, item.from); } catch { /* best effort */ }
          try {
            const row = await prisma.docFile.findFirst({ where: { ownerId, storagePath: item.to } });
            if (row) {
              await prisma.docFile.update({ where: { id: row.id }, data: { storagePath: item.from, url: BunnyStorageService.driveUrlFor(item.from) } });
            }
          } catch { /* best effort */ }
        }
        throw new Error(`No se pudo mover el contenido en Bunny: ${e.message}`);
      }
    }

    const updated = await prisma.docFolder.update({
      where: { id },
      data: { name: newName, parentId: newParentId },
    });
    res.json({ success: true, data: updated });
  } catch (error: any) {
    console.error('doc-drive patch folder:', error);
    res.status(400).json({ success: false, message: error.message || 'No se pudo actualizar la carpeta.' });
  }
});

router.delete('/folders/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const id = parseInt(req.params.id as string, 10);
    const folder = await prisma.docFolder.findFirst({ where: { id, ownerId, deletedAt: null } });
    if (!folder) {
      res.status(404).json({ success: false, message: 'Carpeta no encontrada.' });
      return;
    }
    const childCount = await prisma.docFolder.count({ where: { ownerId, parentId: id, deletedAt: null } });
    const fileCount = await prisma.docFile.count({ where: { ownerId, folderId: id, deletedAt: null } });
    if (childCount > 0 || fileCount > 0) {
      res.status(400).json({
        success: false,
        message: 'La carpeta no está vacía. Elimina o mueve su contenido primero.',
      });
      return;
    }
    const folderPath = await getFolderPath(id, ownerId);
    await prisma.docFolder.delete({ where: { id } });
    try {
      await BunnyStorageService.deleteDriveObject(joinPath(ROOT, folderPath, '.keep'));
    } catch { /* marcador opcional */ }
    try {
      await BunnyStorageService.deleteDriveFolderIfEmpty(joinPath(ROOT, folderPath));
    } catch { /* best effort */ }
    res.json({ success: true, message: 'Carpeta eliminada.' });
  } catch (error: any) {
    console.error('doc-drive delete folder:', error);
    res.status(400).json({ success: false, message: error.message || 'No se pudo eliminar la carpeta.' });
  }
});

// ────────────────────────────────────────────────────────────────────────────
// Archivos
// ────────────────────────────────────────────────────────────────────────────
router.post('/upload', upload.array('files', 20), async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const rawFolderId = req.body?.folderId;
    const folderId = rawFolderId === undefined || rawFolderId === null || rawFolderId === '' || rawFolderId === 'null'
      ? null
      : parseInt(String(rawFolderId), 10);
    await assertFolder(folderId, ownerId);
    const files = (req.files as Express.Multer.File[] | undefined) || [];
    if (!files.length) {
      res.status(400).json({ success: false, message: 'No se recibió ningún archivo.' });
      return;
    }
    const folderPath = await getFolderPath(folderId, ownerId);
    const created: any[] = [];
    const errors: Array<{ file: string; message: string }> = [];

    for (const file of files) {
      try {
        const original = sanitizeName(file.originalname, 200);
        const name = await uniqueFileName(ownerId, folderId, original);
        const result = await BunnyStorageService.uploadDriveFile({
          folderPath,
          fileName: name,
          fileBuffer: file.buffer,
          contentType: file.mimetype,
        });
        const row = await prisma.docFile.create({
          data: {
            ownerId,
            folderId,
            name,
            originalName: file.originalname,
            mimeType: file.mimetype || 'application/octet-stream',
            extension: (path.extname(name).replace('.', '') || 'bin').toLowerCase(),
            sizeBytes: file.size,
            storagePath: result.bunnyPath,
            url: result.bunnyUrl,
            uploadedById: ownerId,
          },
        });
        created.push(row);
      } catch (e: any) {
        console.error('upload drive file:', e);
        errors.push({ file: file.originalname, message: e.message || 'Error al subir.' });
      }
    }

    res.status(created.length ? 201 : 500).json({
      success: created.length > 0,
      message: created.length
        ? `${created.length} archivo(s) subido(s).`
        : 'No se pudo subir ningún archivo.',
      data: created,
      errors,
    });
  } catch (error: any) {
    console.error('doc-drive upload:', error);
    res.status(400).json({ success: false, message: error.message || 'Error al subir archivos.' });
  }
});

router.patch('/files/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const id = parseInt(req.params.id as string, 10);
    const file = await prisma.docFile.findFirst({ where: { id, ownerId, deletedAt: null } });
    if (!file) {
      res.status(404).json({ success: false, message: 'Archivo no encontrado.' });
      return;
    }
    const hasName = req.body?.name !== undefined;
    const hasFolder = req.body?.folderId !== undefined;
    if (!hasName && !hasFolder) {
      res.status(400).json({ success: false, message: 'Nada que actualizar.' });
      return;
    }

    let newName = file.name;
    if (hasName) {
      const ext = path.extname(file.name);
      const raw = sanitizeName(String(req.body.name), 200);
      newName = ext && !path.extname(raw) ? `${raw}${ext}` : raw;
    }
    let newFolderId = file.folderId;
    if (hasFolder) {
      const raw = req.body.folderId;
      newFolderId = raw === null || raw === '' || raw === 'null' ? null : parseInt(String(raw), 10);
    }
    await assertFolder(newFolderId, ownerId);

    if (newName !== file.name || newFolderId !== file.folderId) {
      const duplicate = await prisma.docFile.findFirst({
        where: { ownerId, folderId: newFolderId, name: newName, deletedAt: null, id: { not: id } },
      });
      if (duplicate) {
        res.status(409).json({ success: false, message: 'Ya existe un archivo con ese nombre en el destino.' });
        return;
      }
    }

    const folderPath = await getFolderPath(newFolderId, ownerId);
    const newStoragePath = joinPath(ROOT, folderPath, newName);
    if (newStoragePath !== file.storagePath) {
      await BunnyStorageService.moveDriveObject(file.storagePath, newStoragePath);
    }
    const updated = await prisma.docFile.update({
      where: { id },
      data: {
        name: newName,
        folderId: newFolderId,
        storagePath: newStoragePath,
        url: BunnyStorageService.driveUrlFor(newStoragePath),
      },
    });
    res.json({ success: true, data: updated });
  } catch (error: any) {
    console.error('doc-drive patch file:', error);
    res.status(400).json({ success: false, message: error.message || 'No se pudo actualizar el archivo.' });
  }
});

router.delete('/files/:id', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const id = parseInt(req.params.id as string, 10);
    const file = await prisma.docFile.findFirst({ where: { id, ownerId, deletedAt: null } });
    if (!file) {
      res.status(404).json({ success: false, message: 'Archivo no encontrado.' });
      return;
    }
    const trashPath = joinPath(ROOT, TRASH, `${file.id}_${file.name}`);
    await BunnyStorageService.moveDriveObject(file.storagePath, trashPath);
    await prisma.docFile.update({
      where: { id },
      data: { deletedAt: new Date(), storagePath: trashPath, url: BunnyStorageService.driveUrlFor(trashPath) },
    });
    res.json({ success: true, message: 'Archivo enviado a la papelera.' });
  } catch (error: any) {
    console.error('doc-drive delete file:', error);
    res.status(400).json({ success: false, message: error.message || 'No se pudo enviar a la papelera.' });
  }
});

router.post('/files/:id/restore', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const id = parseInt(req.params.id as string, 10);
    const file = await prisma.docFile.findFirst({ where: { id, ownerId, deletedAt: { not: null } } });
    if (!file) {
      res.status(404).json({ success: false, message: 'Archivo no encontrado en la papelera.' });
      return;
    }
    const folderPath = await getFolderPath(file.folderId, ownerId);
    const restoredName = await uniqueFileName(ownerId, file.folderId, file.name);
    const restoredPath = joinPath(ROOT, folderPath, restoredName);
    await BunnyStorageService.moveDriveObject(file.storagePath, restoredPath);
    const updated = await prisma.docFile.update({
      where: { id },
      data: {
        deletedAt: null,
        name: restoredName,
        storagePath: restoredPath,
        url: BunnyStorageService.driveUrlFor(restoredPath),
      },
    });
    res.json({ success: true, data: updated });
  } catch (error: any) {
    console.error('doc-drive restore file:', error);
    res.status(400).json({ success: false, message: error.message || 'No se pudo restaurar el archivo.' });
  }
});

router.delete('/files/:id/permanent', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const id = parseInt(req.params.id as string, 10);
    const file = await prisma.docFile.findFirst({ where: { id, ownerId } });
    if (!file) {
      res.status(404).json({ success: false, message: 'Archivo no encontrado.' });
      return;
    }
    try { await BunnyStorageService.deleteDriveObject(file.storagePath); } catch (e) { console.error('delete object:', e); }
    await prisma.docFile.delete({ where: { id } });
    res.json({ success: true, message: 'Archivo eliminado definitivamente.' });
  } catch (error: any) {
    console.error('doc-drive permanent delete:', error);
    res.status(400).json({ success: false, message: error.message || 'No se pudo eliminar el archivo.' });
  }
});

router.delete('/trash', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const files = await prisma.docFile.findMany({ where: { ownerId, deletedAt: { not: null } } });
    for (const file of files) {
      try { await BunnyStorageService.deleteDriveObject(file.storagePath); } catch (e) { console.error('empty trash object:', e); }
    }
    const result = await prisma.docFile.deleteMany({ where: { ownerId, deletedAt: { not: null } } });
    res.json({ success: true, message: `Papelera vaciada (${result.count} archivo(s)).` });
  } catch (error: any) {
    console.error('doc-drive empty trash:', error);
    res.status(500).json({ success: false, message: 'No se pudo vaciar la papelera.' });
  }
});

router.get('/files/:id/download', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const id = parseInt(req.params.id as string, 10);
    const file = await prisma.docFile.findFirst({ where: { id, ownerId } });
    if (!file) {
      res.status(404).json({ success: false, message: 'Archivo no encontrado.' });
      return;
    }

    let buffer: Buffer;
    if (file.url.startsWith('/uploads/')) {
      const localPath = path.resolve(__dirname, '../../uploads', file.url.replace(/^\/uploads\//, ''));
      buffer = fs.readFileSync(localPath);
    } else {
      const upstream = await fetch(file.url);
      if (!upstream.ok) throw new Error(`No se pudo descargar (${upstream.status}).`);
      buffer = Buffer.from(await upstream.arrayBuffer());
    }
    const safeName = file.name.replace(/["\r\n]/g, '').slice(0, 180) || 'documento';
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (error: any) {
    console.error('doc-drive download:', error);
    res.status(500).json({ success: false, message: error.message || 'No se pudo descargar el archivo.' });
  }
});

router.get('/files/:id/preview', async (req: Request, res: Response): Promise<void> => {
  try {
    const ownerId = owner(req);
    const id = parseInt(req.params.id as string, 10);
    const file = await prisma.docFile.findFirst({ where: { id, ownerId } });
    if (!file) {
      res.status(404).json({ success: false, message: 'Archivo no encontrado.' });
      return;
    }
    if (/^image\//.test(file.mimeType) || file.mimeType === 'application/pdf') {
      res.redirect(file.url);
      return;
    }
    res.redirect(`/api/doc-drive/files/${file.id}/download`);
  } catch (error: any) {
    console.error('doc-drive preview:', error);
    res.status(500).json({ success: false, message: 'No se pudo previsualizar el archivo.' });
  }
});

export default router;
