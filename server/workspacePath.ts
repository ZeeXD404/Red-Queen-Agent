import fs from 'fs';
import path from 'path';

/**
 * Strictly confines a relative path inside `workspaceRoot`, blocking:
 * - parent-directory traversal (`..`)
 * - sibling-prefix bypasses (`/workspace` vs `/workspace-evil`)
 * - symlinks escaping outside `workspaceRoot`
 */
export function resolveStrictWorkspacePath(workspaceRoot: string, relPath: string): string {
  const normRoot = path.resolve(workspaceRoot);
  if (relPath.includes('\0')) {
    throw new Error('Null byte in path is not allowed');
  }
  const clean = (relPath || '').replace(/^\/+/, '');
  const resolved = path.resolve(normRoot, clean);

  if (resolved !== normRoot && !resolved.startsWith(normRoot + path.sep)) {
    throw new Error(`Path escapes workspace sandbox: ${relPath}`);
  }

  // Symlink confinement: resolve real path of target or nearest existing ancestor
  if (fs.existsSync(normRoot)) {
    const realRoot = fs.realpathSync(normRoot);
    let probe = resolved;
    while (!fs.existsSync(probe)) {
      const parent = path.dirname(probe);
      if (parent === probe) break;
      probe = parent;
    }
    if (fs.existsSync(probe)) {
      const realProbe = fs.realpathSync(probe);
      if (realProbe !== realRoot && !realProbe.startsWith(realRoot + path.sep)) {
        throw new Error(`Symlink target escapes workspace sandbox: ${relPath}`);
      }
    }
  }

  return resolved;
}
