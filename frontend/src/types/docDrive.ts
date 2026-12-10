// frontend/src/types/docDrive.ts
export interface DriveFolder {
  id: number;
  name: string;
  parentId: number | null;
  path?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface DriveFile {
  id: number;
  folderId: number | null;
  name: string;
  originalName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  storagePath: string;
  url: string;
  folderPath?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface DriveBreadcrumb {
  id: number | null;
  name: string;
}

export interface DriveItemsResponse {
  view: 'home' | 'images' | 'docs' | 'recent' | 'trash';
  folder: DriveFolder | null;
  breadcrumbs: DriveBreadcrumb[];
  folders: DriveFolder[];
  files: DriveFile[];
}

export interface DriveTreeResponse {
  folders: DriveFolder[];
  counts: Record<string, number>;
}

export type DriveView = 'home' | 'images' | 'docs' | 'recent' | 'trash';
