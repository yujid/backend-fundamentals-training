import type { FastifyRequest } from 'fastify';
import sharp from 'sharp';
import { ApiError } from '@/core/http/api-error';

const limits = { files: 1, fields: 0, parts: 1, fileSize: 5 * 1024 * 1024 };
const invalid = () => new ApiError(400, 'invalid_photo');

export async function readPhoto(request: FastifyRequest) {
  if (!request.isMultipart()) throw new ApiError(400, 'invalid_multipart');

  let file: { bytes: Buffer; mime: string } | undefined;
  try {
    for await (const part of request.parts({ limits })) {
      if (part.type !== 'file' || part.fieldname !== 'file' || file)
        throw invalid();

      file = { bytes: await part.toBuffer(), mime: part.mimetype };
    }
  } catch (error) {
    if (
      error instanceof request.server.multipartErrors.RequestFileTooLargeError
    )
      throw new ApiError(413, 'photo_too_large');

    throw new ApiError(400, 'invalid_multipart');
  }

  if (!file || !file.bytes.length) throw invalid();

  return normalizePhoto(file.bytes, file.mime);
}

function detectFormat(bytes: Buffer) {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])))
    return 'jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    return 'png';
  if (
    bytes.toString('latin1', 0, 4) === 'RIFF' &&
    bytes.toString('latin1', 8, 12) === 'WEBP'
  )
    return 'webp';
}

// The PNG decoder can expose only the first frame of an APNG.
function animatedPng(bytes: Buffer) {
  for (
    let offset = 8;
    offset + 12 <= bytes.length;
    offset += bytes.readUInt32BE(offset) + 12
  ) {
    const chunk = bytes.toString('latin1', offset + 4, offset + 8);
    if (chunk === 'acTL') return true;
    if (chunk === 'IDAT') return false;
  }
  return false;
}

async function normalizePhoto(bytes: Buffer, mime: string) {
  const format = detectFormat(bytes);
  if (!format || mime !== 'image/' + format)
    throw new ApiError(415, 'unsupported_photo_type');

  if (format === 'png' && animatedPng(bytes)) throw invalid();

  try {
    const image = sharp(bytes, {
      limitInputPixels: 4096 * 4096,
      failOn: 'warning',
    });
    const info = await image.metadata();
    if (
      info.format !== format ||
      (info.pages ?? 1) !== 1 ||
      info.width < 64 ||
      info.height < 64 ||
      info.width > 4096 ||
      info.height > 4096
    )
      throw invalid();

    const output = await image
      .autoOrient()
      .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
      .webp()
      .toBuffer();

    if (output.length > 2 * 1024 * 1024) throw invalid();

    return output;
  } catch {
    throw invalid();
  }
}
