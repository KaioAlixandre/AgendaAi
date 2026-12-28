import { z } from 'zod';
import { isOwnCloudinaryUrl } from './cloudinary.js';

// Só aceita imagens enviadas pelo nosso upload: Cloudinary da conta ou disco local.
const LOCAL_UPLOAD = /^\/uploads\/\d+\/[a-f0-9]+\.(jpg|png|webp)$/;

export const imageUrlSchema = z
  .string()
  .refine((u) => LOCAL_UPLOAD.test(u) || isOwnCloudinaryUrl(u), 'Imagem inválida')
  .nullable()
  .optional();
