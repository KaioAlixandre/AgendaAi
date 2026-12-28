import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary';

// Hospedagem das imagens (serviços, produtos e, depois, logo), como no Mira Delivery.
// Sem as três variáveis, o upload cai no disco local (bom para desenvolvimento).
const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

export const cloudinaryEnabled = Boolean(cloudName && apiKey && apiSecret);

if (cloudinaryEnabled) {
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
}

/** Pasta raiz das imagens na conta (permite dividir a conta com outros sistemas). */
const ROOT = process.env.CLOUDINARY_FOLDER?.trim() || 'agendaai';

/**
 * Envia a imagem e devolve a URL https. Já chega reduzida (até 1000px)
 * e com qualidade automática, para a página da barbearia abrir rápido no celular.
 */
export function uploadImage(buf: Buffer, folder: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: `${ROOT}/${folder}`,
        resource_type: 'image',
        transformation: [{ width: 1000, height: 1000, crop: 'limit', quality: 'auto' }],
      },
      (error, result?: UploadApiResponse) => {
        if (error || !result) return reject(error ?? new Error('Falha no upload'));
        resolve(result.secure_url);
      },
    );
    stream.end(buf);
  });
}

/** Só aceitamos imagens da nossa própria conta (evita links externos arbitrários). */
export function isOwnCloudinaryUrl(url: string): boolean {
  if (!cloudName) return false;
  const prefix = `https://res.cloudinary.com/${cloudName}/image/upload/`;
  return url.startsWith(prefix) && url.length < 500 && /^[\w\-./,]+$/.test(url.slice(prefix.length));
}
