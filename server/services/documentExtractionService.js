import { readDocument } from './localOcrService.js';
import { documentPreview } from './documentParsing.js';

export { extractFields, parseQuickAddText } from './documentParsing.js';

export async function uploadAndExtract({ fileName, mimeType, kind, data }) {
  const { text, status } = await readDocument(data, mimeType);
  return documentPreview({ fileName, mimeType, kind, text, status });
}
