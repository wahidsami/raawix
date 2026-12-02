import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Normalize an artifact or screenshot path (absolute Unix/Windows container path
 * or relative path) into a durable scan-relative key such as `pages/1/screenshot.png`.
 * Returns null if the path is empty or attempts directory traversal.
 */
export function normalizeArtifactRelativePath(
  rawPath: string | null | undefined,
  scanId?: string | null
): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;

  // Normalize Windows backslashes to forward slashes
  const slashNormalized = trimmed.replace(/\\/g, '/');

  // Reject any path traversal segments
  if (slashNormalized.split('/').some((seg) => seg === '..')) {
    return null;
  }

  // 1. If path contains `/pages/`, extract from `pages/...` onward
  const pagesIdx = slashNormalized.toLowerCase().lastIndexOf('/pages/');
  if (pagesIdx !== -1) {
    return slashNormalized.slice(pagesIdx + 1); // `pages/...`
  }
  if (slashNormalized.toLowerCase().startsWith('pages/')) {
    return slashNormalized;
  }

  // 2. If scanId is known and path contains `/${scanId}/`, extract after `/${scanId}/`
  if (scanId) {
    const marker = `/${scanId}/`;
    const scanIdx = slashNormalized.indexOf(marker);
    if (scanIdx !== -1) {
      const rel = slashNormalized.slice(scanIdx + marker.length).replace(/^\/+/, '');
      return rel || null;
    }
  }

  // 3. Reject raw absolute filesystem paths that didn't match scan/pages markers
  if (slashNormalized.startsWith('/') || /^[a-zA-Z]:\//.test(slashNormalized)) {
    // Fallback to basename only if it's a top-level file, else reject unsafe/unmapped root path
    const parts = slashNormalized.split('/').filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : null;
  }

  return slashNormalized.replace(/^\/+/, '') || null;
}

/**
 * Resolve a scan artifact path safely inside `outputDir/scanId` (or `outputDir` fallback).
 * Returns the verified absolute filesystem path if it exists on disk, or null otherwise.
 */
export function resolveScanArtifactFile(
  outputDir: string,
  scanId: string,
  rawPath: string | null | undefined
): { resolvedPath: string; relativePath: string } | null {
  const rel = normalizeArtifactRelativePath(rawPath, scanId);
  if (!rel) return null;

  const outputRoot = resolve(outputDir);
  const scanRoot = resolve(join(outputRoot, scanId));

  // Primary: inside outputDir/scanId/
  const candidate = resolve(join(scanRoot, rel));
  if (candidate.startsWith(scanRoot) && existsSync(candidate)) {
    return { resolvedPath: candidate, relativePath: rel };
  }

  // Secondary fallback: if rel already includes scanId or is directly under outputRoot
  const altCandidate = resolve(join(outputRoot, rel));
  if (altCandidate.startsWith(outputRoot) && existsSync(altCandidate)) {
    return { resolvedPath: altCandidate, relativePath: rel };
  }

  return null;
}
