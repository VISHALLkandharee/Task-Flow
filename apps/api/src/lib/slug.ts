import crypto from 'crypto';
import { prisma } from './prisma';

const MAX_SLUG_LENGTH = 48;

/** Lowercase, ASCII-only, dash-separated slug. Never returns an empty string. */
export const slugify = (input: string): string => {
  const slug = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents: "Café" -> "Cafe"
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, '');

  return slug || 'workspace';
};

/**
 * Returns a workspace slug that no other workspace uses.
 * Pass the workspace's own id when renaming, so keeping its current slug is allowed.
 */
export async function generateUniqueSlug(
  name: string,
  excludeWorkspaceId?: string
): Promise<string> {
  const base = slugify(name);

  const existing = await prisma.workspace.findUnique({
    where: { slug: base },
    select: { id: true },
  });

  if (!existing || existing.id === excludeWorkspaceId) return base;

  const suffix = `${Date.now().toString(36)}${crypto.randomBytes(2).toString('hex')}`;
  return `${base}-${suffix}`;
}
