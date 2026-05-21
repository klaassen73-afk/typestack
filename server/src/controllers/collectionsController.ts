import fs from 'node:fs';
import path from 'node:path';
import archiver from 'archiver';
import type { Request, Response } from 'express';
import { ForbiddenError, NotFoundError } from '../lib/errors';
import {
  addCollectionMember,
  addFontToCollection,
  createCollection,
  deleteCollection,
  getCollectionById,
  getCollectionWithFonts,
  listAccessibleCollections,
  listCollectionMembers,
  removeCollectionMember,
  removeFontFromCollection,
  updateCollection,
  userHasCollectionAccess,
} from '../models/collection';
import { getUserByEmail } from '../models/user';
import { getFontById } from '../models/font';
import * as activation from '../services/activation';
import type {
  AddFontToCollectionBody,
  CollectionActivationBody,
  CreateCollectionBody,
  UpdateCollectionBody,
} from '../validators/collections';

async function loadAccessibleCollection(id: string, userId: string, userRole: string) {
  const col = await getCollectionById(id);
  if (!col) throw new NotFoundError('Collection');
  const isAdmin = userRole === 'admin';
  if (isAdmin) return col;
  const hasAccess = col.ownerUserId === userId
    ? true
    : await userHasCollectionAccess(id, userId, false);
  if (!hasAccess) throw new ForbiddenError('You do not have access to this collection');
  return col;
}

// Member-modifying actions are owner-only (admin override). Use this for the
// "share/unshare" endpoints; read-only access only requires loadAccessibleCollection.
async function loadOwnedCollection(id: string, userId: string, userRole: string) {
  const col = await getCollectionById(id);
  if (!col) throw new NotFoundError('Collection');
  if (userRole !== 'admin' && col.ownerUserId !== userId) {
    throw new ForbiddenError('Only the owner (or an admin) can manage this collection');
  }
  return col;
}

export async function listCollectionsHandler(req: Request, res: Response): Promise<void> {
  const collections = await listAccessibleCollections(req.user!.id, req.user!.role === 'admin');
  res.json({ data: collections });
}

export async function createCollectionHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as CreateCollectionBody;
  const collection = await createCollection({
    name: body.name,
    description: body.description ?? null,
    outputProfile: body.outputProfile ?? null,
    ownerUserId: req.user!.id,
  });
  res.status(201).json(collection);
}

export async function getCollectionHandler(req: Request, res: Response): Promise<void> {
  await loadAccessibleCollection((req.params as { id: string }).id, req.user!.id, req.user!.role);
  const detail = await getCollectionWithFonts((req.params as { id: string }).id);
  if (!detail) throw new NotFoundError('Collection');
  res.json(detail);
}

export async function updateCollectionHandler(req: Request, res: Response): Promise<void> {
  // Renaming / changing profile is owner-only.
  await loadOwnedCollection((req.params as { id: string }).id, req.user!.id, req.user!.role);
  const body = req.body as UpdateCollectionBody;
  const updated = await updateCollection((req.params as { id: string }).id, body);
  if (!updated) throw new NotFoundError('Collection');
  res.json(updated);
}

export async function deleteCollectionHandler(req: Request, res: Response): Promise<void> {
  // Deleting is owner-only.
  await loadOwnedCollection((req.params as { id: string }).id, req.user!.id, req.user!.role);
  const ok = await deleteCollection((req.params as { id: string }).id);
  if (!ok) throw new NotFoundError('Collection');
  res.json({ success: true });
}

// ---- Sharing / membership -----------------------------------------------

export async function listMembersHandler(req: Request, res: Response): Promise<void> {
  // Anyone with access can see who else has access.
  await loadAccessibleCollection((req.params as { id: string }).id, req.user!.id, req.user!.role);
  const id = (req.params as { id: string }).id;
  const members = await listCollectionMembers(id);
  const owner = await getCollectionById(id);
  res.json({
    ownerUserId: owner?.ownerUserId ?? null,
    members,
  });
}

export async function addMemberHandler(req: Request, res: Response): Promise<void> {
  await loadOwnedCollection((req.params as { id: string }).id, req.user!.id, req.user!.role);
  const body = req.body as { email: string };
  const target = await getUserByEmail(body.email);
  if (!target) throw new NotFoundError(`No user with email ${body.email}`);
  const collectionId = (req.params as { id: string }).id;
  const col = await getCollectionById(collectionId);
  if (col?.ownerUserId === target.id) {
    return void res.json({
      success: true,
      added: false,
      member: target,
      note: 'user is the owner',
    });
  }
  const added = await addCollectionMember(collectionId, target.id);
  res.status(added ? 201 : 200).json({ success: true, added, member: target });
}

export async function removeMemberHandler(req: Request, res: Response): Promise<void> {
  await loadOwnedCollection((req.params as { id: string }).id, req.user!.id, req.user!.role);
  const params = req.params as { id: string; userId: string };
  const ok = await removeCollectionMember(params.id, params.userId);
  if (!ok) throw new NotFoundError('Member');
  res.json({ success: true });
}

export async function addFontHandler(req: Request, res: Response): Promise<void> {
  await loadAccessibleCollection((req.params as { id: string }).id, req.user!.id, req.user!.role);
  const body = req.body as AddFontToCollectionBody;
  const font = await getFontById(body.fontId);
  if (!font) throw new NotFoundError('Font');
  const added = await addFontToCollection((req.params as { id: string }).id, body.fontId, body.sortOrder);
  res.status(added ? 201 : 200).json({ success: true, added });
}

export async function removeFontHandler(req: Request, res: Response): Promise<void> {
  await loadAccessibleCollection((req.params as { id: string }).id, req.user!.id, req.user!.role);
  const params = req.params as { id: string; fontId: string };
  const ok = await removeFontFromCollection(params.id, params.fontId);
  if (!ok) throw new NotFoundError('Font in collection');
  res.json({ success: true });
}

export async function activateCollectionHandler(req: Request, res: Response): Promise<void> {
  await loadAccessibleCollection((req.params as { id: string }).id, req.user!.id, req.user!.role);
  const body = (req.body ?? {}) as CollectionActivationBody;
  const result = await activation.activateCollection({
    userId: req.user!.id,
    collectionId: (req.params as { id: string }).id,
    appName: body.appName ?? null,
  });
  res.json(result);
}

export async function deactivateCollectionHandler(req: Request, res: Response): Promise<void> {
  await loadAccessibleCollection((req.params as { id: string }).id, req.user!.id, req.user!.role);
  const body = (req.body ?? {}) as CollectionActivationBody;
  const result = await activation.deactivateCollection({
    userId: req.user!.id,
    collectionId: (req.params as { id: string }).id,
    appName: body.appName ?? null,
  });
  res.json(result);
}

export async function exportCollectionHandler(req: Request, res: Response): Promise<void> {
  await loadAccessibleCollection((req.params as { id: string }).id, req.user!.id, req.user!.role);
  const format = (req.query.format as string | undefined) ?? 'json';
  const detail = await getCollectionWithFonts((req.params as { id: string }).id);
  if (!detail) throw new NotFoundError('Collection');

  if (format === 'json') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${detail.name}.json"`);
    res.send(JSON.stringify(detail, null, 2));
    return;
  }

  if (format === 'css') {
    const css = detail.fonts
      .map((f) => {
        const family = f.familyName;
        const url = f.filePath ? `/api/fonts/${f.id}/download` : '';
        return `@font-face {\n  font-family: ${JSON.stringify(family)};\n  src: url(${JSON.stringify(url)});\n}`;
      })
      .join('\n\n');
    res.setHeader('Content-Type', 'text/css');
    res.setHeader('Content-Disposition', `attachment; filename="${detail.name}.css"`);
    res.send(css);
    return;
  }

  if (format === 'zip') {
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safe(detail.name)}.zip"`);
    const archive = archiver('zip', { zlib: { level: 5 } });
    archive.on('warning', (err) => {
      // eslint-disable-next-line no-console
      console.warn('[export-zip]', err.message);
    });
    archive.on('error', (err) => {
      // eslint-disable-next-line no-console
      console.error('[export-zip] fatal', err);
      res.end();
    });
    archive.pipe(res);

    const manifest = {
      collection: {
        id: detail.id,
        name: detail.name,
        description: detail.description,
        outputProfile: detail.outputProfile,
        ownerUserId: detail.ownerUserId,
        fontCount: detail.fonts.length,
        exportedAt: new Date().toISOString(),
      },
      fonts: detail.fonts.map((f) => ({
        id: f.id,
        familyName: f.familyName,
        subfamily: f.subfamily,
        postscriptName: f.postscriptName,
        source: f.source,
        category: f.category,
        bundledFilename: f.filePath ? path.basename(f.filePath) : null,
        bundledPath: f.filePath
          ? `fonts/${safe(f.familyName)}/${path.basename(f.filePath)}`
          : null,
      })),
    };
    archive.append(JSON.stringify(manifest, null, 2), { name: 'manifest.json' });

    let missingBinaries = 0;
    for (const f of detail.fonts) {
      if (f.filePath && fs.existsSync(f.filePath)) {
        archive.file(f.filePath, {
          name: `fonts/${safe(f.familyName)}/${path.basename(f.filePath)}`,
        });
      } else {
        missingBinaries++;
      }
    }
    if (missingBinaries > 0) {
      archive.append(
        `${missingBinaries} font(s) in this collection have no binary on the server ` +
          `(typically Adobe Fonts that haven't been uploaded). See manifest.json.\n`,
        { name: 'README.txt' },
      );
    }
    await archive.finalize();
    return;
  }

  res.status(400).json({
    error: { code: 'VALIDATION_ERROR', message: `Unknown export format: ${format}` },
  });
}

function safe(s: string): string {
  return s.replace(/[\\/:*?"<>|]/g, '_').trim() || 'collection';
}
