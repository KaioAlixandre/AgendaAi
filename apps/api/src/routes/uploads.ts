import type { FastifyInstance } from 'fastify';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { requireStaff } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';
import { cloudinaryEnabled, uploadImage } from '../lib/cloudinary.js';

export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? 'uploads');
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

/** Confere o tipo pelo conteúdo do arquivo (não confia na extensão nem no mimetype enviado). */
function detectImage(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export async function uploadRoutes(app: FastifyInstance) {
  // Foto de serviço/produto (e, depois, logo). Só o dono envia.
  app.post('/panel/uploads', async (req) => {
    const { shop } = await requireStaff(req, ['owner']);
    const file = await req.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
    if (!file) throw new AppError(400, 'Envie uma imagem');
    const buf = await file.toBuffer().catch(() => {
      throw new AppError(413, 'A imagem pode ter no máximo 3 MB');
    });
    if (file.file.truncated) throw new AppError(413, 'A imagem pode ter no máximo 3 MB');
    const ext = detectImage(buf);
    if (!ext) throw new AppError(400, 'Formato não suportado. Use JPG, PNG ou WEBP.');

    // Produção: Cloudinary (uma pasta por barbearia). Sem configuração: disco local.
    if (cloudinaryEnabled) {
      try {
        return { url: await uploadImage(buf, `shop-${shop.id}`) };
      } catch (e) {
        req.log.error(e, 'upload cloudinary');
        throw new AppError(502, 'Não foi possível enviar a imagem agora. Tente de novo.');
      }
    }

    const dir = path.join(UPLOAD_DIR, String(shop.id));
    await mkdir(dir, { recursive: true });
    const name = `${randomBytes(12).toString('hex')}.${ext}`;
    await writeFile(path.join(dir, name), buf);
    return { url: `/uploads/${shop.id}/${name}` };
  });
}
