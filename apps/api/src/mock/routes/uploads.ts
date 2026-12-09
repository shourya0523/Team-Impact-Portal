import {
  IdParams,
  MediaLink,
  UPLOAD_LIMITS,
  UploadRequest,
  UploadResponse,
} from '@team-impact/contracts';
import { z } from 'zod';
import type { ZodApp } from '../../zod';
import { originOf } from '../origin';
import {
  canViewUpload,
  completeUpload,
  receiveFile,
  startUpload,
  takeDownUpload,
} from '../uploads';
import type { MockWorld } from '../world';
import { httpError, type Guards } from './context';

/** Every type the upload contract accepts, read as raw bytes on the mock's signed URL. */
const FILE_TYPES = [...new Set(Object.values(UPLOAD_LIMITS).flatMap((l) => [...l.mimeTypes]))];
const MAX_BYTES = Math.max(...Object.values(UPLOAD_LIMITS).map((l) => l.maxBytes));
/** As the real API (routes/media.ts): a file read is per person, so no cache keeps it. */
const NO_STORE = 'private, no-store';

/** Uploads (see ../uploads.ts): the real API's routes, with files kept in memory. */
export const registerUploadRoutes = (
  app: ZodApp,
  world: MockWorld,
  { viewer, requireRole }: Guards,
) => {
  // The signed URL receives the file itself, not JSON.
  app.addContentTypeParser(
    FILE_TYPES,
    { parseAs: 'buffer', bodyLimit: MAX_BYTES },
    (_r, body, done) => done(null, body),
  );

  app.post(
    '/uploads',
    { schema: { body: UploadRequest, response: { 201: UploadResponse } } },
    async (request, reply) => {
      const u = viewer(request);
      const result = startUpload(world, u, request.body);
      if ('error' in result) throw httpError(result.status, result.error);
      return reply.status(201).send({
        mediaId: result.id,
        url: `${originOf(request)}/mock-storage/${result.id}?token=${result.token}`,
        method: 'PUT' as const,
        headers: { 'content-type': result.mimeType },
        expiresAt: new Date(result.expiresAt).toISOString(),
      });
    },
  );

  // The mock's stand-in for a presigned bucket URL: the link itself is the permission.
  app.put(
    '/mock-storage/:id',
    { schema: { params: IdParams, querystring: z.object({ token: z.string().optional() }) } },
    async (request, reply) => {
      const bytes = request.body;
      if (!Buffer.isBuffer(bytes)) throw httpError(415, 'Send the file itself');
      const error = receiveFile(
        world,
        request.params.id,
        request.query.token,
        request.headers['content-type'],
        bytes,
      );
      if (error) throw httpError(error.status, error.error);
      return reply.status(200).send();
    },
  );

  app.post('/uploads/:id/complete', { schema: { params: IdParams } }, async (request, reply) => {
    const u = viewer(request);
    const id = request.params.id;
    const error = completeUpload(world, u, id, `${originOf(request)}/media/${id}`);
    if (error) throw httpError(error.status, error.error);
    return reply.status(204).send();
  });

  app.post(
    '/staff/media/:id/takedown',
    { schema: { params: IdParams } },
    async (request, reply) => {
      requireRole(request, 'staff');
      const id = request.params.id.toLowerCase();
      const upload = world.uploads.find((x) => x.id.toLowerCase() === id);
      if (!upload) throw httpError(404, 'File not found');
      takeDownUpload(world, upload);
      return reply.status(204).send();
    },
  );

  // For clients that send their session in a header (the native app on the real API). The mock's
  // files are served right here, so the link is its own `GET /media/:id`.
  app.get(
    '/media/:id/link',
    { schema: { params: IdParams, response: { 200: MediaLink } } },
    async (request, reply) => {
      reply.header('cache-control', NO_STORE);
      const u = viewer(request);
      const upload = world.uploads.find((x) => x.id === request.params.id);
      if (!upload?.bytes || !canViewUpload(world, u, upload))
        throw httpError(404, 'File not found');
      return {
        url: `${originOf(request)}/media/${upload.id}`,
        expiresAt: new Date(Date.now() + 60 * 1000).toISOString(),
      };
    },
  );

  app.get('/media/:id', { schema: { params: IdParams } }, async (request, reply) => {
    reply.header('cache-control', NO_STORE);
    const u = viewer(request);
    const upload = world.uploads.find((x) => x.id === request.params.id);
    // Pending and off-limits files look the same as missing ones.
    if (!upload?.bytes || !canViewUpload(world, u, upload)) throw httpError(404, 'File not found');
    return reply.header('content-type', upload.mimeType).send(upload.bytes);
  });
};
