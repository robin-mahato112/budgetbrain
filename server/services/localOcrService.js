import { execFile } from 'node:child_process';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

const extensions = {
  'image/png': ['png'],
  'image/jpeg': ['jpeg', 'jpg'],
  'application/pdf': ['pdf'],
  'text/plain': ['txt'],
};
const maxText = 128 * 1024;
const maxPixels = 16_000_000;
let running = 0;

// Check image dimensions before starting the decoder, including progressive JPEGs.
function dimensions(data, type) {
  if (type === 'image/png') {
    if (data.length >= 33 && data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      && data.toString('ascii', 12, 16) === 'IHDR') return [data.readUInt32BE(16), data.readUInt32BE(20)];
    return null;
  }
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return null;
  let offset = 2;
  while (offset + 9 < data.length && data[offset] === 0xff) {
    while (data[offset] === 0xff) offset++;
    if (offset + 8 >= data.length) break;
    const marker = data[offset++];
    const bytes = data.readUInt16BE(offset);
    if (bytes < 2 || offset + bytes > data.length || marker === 0xda) break;
    if (marker >= 0xc0 && marker <= 0xc3 && bytes >= 8) {
      return [data.readUInt16BE(offset + 5), data.readUInt16BE(offset + 3)];
    }
    offset += bytes;
  }
  return null;
}

function validate(data, mimeType) {
  if (!env.UPLOADS_ENABLED) throw new AppError(503, 'UPLOADS_DISABLED', 'Document uploads are disabled.');
  const allowed = env.ALLOWED_UPLOAD_TYPES.toLowerCase().split(',').map((item) => item.trim().replace(/^\./, ''));
  if (!Object.hasOwn(extensions, mimeType) || !extensions[mimeType].some((item) => allowed.includes(item))) {
    throw new AppError(400, 'UNSUPPORTED_FILE_TYPE', 'Choose an enabled image, PDF or text document. Import CSV from Transactions.');
  }
  if (!Buffer.isBuffer(data) || !data.length) throw new AppError(400, 'EMPTY_UPLOAD', 'Choose a non-empty file.');
  if (data.length > env.MAX_UPLOAD_SIZE_MB * 1024 ** 2 || (mimeType === 'text/plain' && data.length > maxText)) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'This document exceeds the upload limit.');
  }
  if (mimeType.startsWith('image/')) {
    const [width, height] = dimensions(data, mimeType) || [];
    if (!width || !height) throw new AppError(400, 'INVALID_IMAGE', 'Choose a valid PNG or JPEG image.');
    if (width * height > maxPixels || Math.max(width, height) > 12_000) {
      throw new AppError(413, 'IMAGE_TOO_LARGE', 'Reduce the image to 16 megapixels or less.');
    }
  }
  if (mimeType === 'application/pdf' && !data.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
    throw new AppError(400, 'INVALID_PDF', 'Choose a valid PDF.');
  }
}

// Pass bytes over pipes. Never use the uploaded name as a path or keep the original file.
function run(command, args, bytes, maxBuffer = maxText) {
  return new Promise((resolve, reject) => {
    const proc = execFile(command, args, {
      encoding: 'buffer', timeout: 6000, killSignal: 'SIGKILL', maxBuffer,
      env: { PATH: process.env.PATH, OMP_THREAD_LIMIT: '1', LANG: 'C.UTF-8' },
    }, (error, stdout) => error ? reject(error) : resolve(stdout));
    proc.stdin.on('error', reject);
    proc.stdin.end(bytes);
  });
}

export async function readDocument(data, mimeType) {
  validate(data, mimeType);
  if (mimeType === 'text/plain') {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { /* malformed text */ }
    if (!text?.trim() || text.includes('\0')) throw new AppError(400, 'INVALID_TEXT', 'Choose a readable UTF-8 text file.');
    return { text, status: 'TEXT_EXTRACTED' };
  }

  const fallback = { text: '', status: 'MANUAL_FALLBACK' };
  if (running >= 2) throw new AppError(429, 'OCR_BUSY', 'Document processing is busy. Please try again shortly.');
  running++;
  try {
    let image = data;
    if (mimeType === 'application/pdf') {
      const text = await run('pdftotext', ['-f', '1', '-l', '3', '-layout', '-', '-'], data);
      if (text.toString().trim()) return { text: text.toString(), status: 'TEXT_EXTRACTED' };
      if (!env.OCR_ENABLED) return fallback;
      image = await run('pdftoppm', ['-f', '1', '-singlefile', '-scale-to', '2200', '-png', '-'], data, 16 * 1024 ** 2);
    }
    if (!env.OCR_ENABLED) return fallback;
    const text = (await run('tesseract', ['stdin', 'stdout', '-l', 'eng', '--psm', '6'], image)).toString().trim();
    return text ? { text, status: 'OCR_EXTRACTED' } : fallback;
  } catch {
    // Missing binaries, timeouts and unreadable scans all require manual review.
    return fallback;
  } finally {
    running--;
  }
}
