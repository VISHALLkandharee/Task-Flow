import { Response } from 'express';
import { prisma } from '../lib/prisma';
import { slugify, generateUniqueSlug } from '../lib/slug';
import { checkEnv } from '../lib/env';
import { getTaskPermissions } from '../lib/taskPermissions';
import { clearTokenCookies, authCookieOptions } from '../lib/jwt';
import {
  escapeHtml,
  renderInviteEmail,
  renderTaskAssignedEmail,
} from '../jobs/emailTemplates';

jest.mock('../lib/prisma', () => ({
  prisma: { workspace: { findUnique: jest.fn() } },
}));

describe('escapeHtml and email templates', () => {
  it('escapes HTML special characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;'
    );
  });

  it('does not let a workspace name inject markup into an invite email', () => {
    const { html } = renderInviteEmail({
      inviterName: 'Mallory',
      workspaceName: '<a href="https://evil.example">Verify your account</a>',
      inviteToken: 'abc123',
    });
    expect(html).not.toContain('<a href="https://evil.example">');
    expect(html).toContain('&lt;a href=&quot;https://evil.example&quot;&gt;');
    expect(html).toContain('/invite/abc123');
  });

  it('escapes task titles and strips line breaks from subjects', () => {
    const { subject, html } = renderTaskAssignedEmail({
      assigneeName: 'Bob',
      assignerName: 'Alice\r\nBcc: victim@example.com',
      taskTitle: '<img src=x onerror=alert(1)>',
      projectName: 'P',
      workspaceName: 'W',
      taskUrl: '/projects/p1',
    });
    expect(html).not.toContain('<img');
    expect(subject).not.toMatch(/[\r\n]/);
  });
});

describe('slugify', () => {
  it.each([
    ['Acme Corp', 'acme-corp'],
    ['  --Hello,  World!!--  ', 'hello-world'],
    ['Café Déjà Vu', 'cafe-deja-vu'],
    ['!!!', 'workspace'],
  ])('%s -> %s', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it('caps the length', () => {
    expect(slugify('a'.repeat(200)).length).toBeLessThanOrEqual(48);
  });
});

describe('generateUniqueSlug', () => {
  it('returns the base slug when it is free', async () => {
    (prisma.workspace.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(generateUniqueSlug('Acme')).resolves.toBe('acme');
  });

  it('keeps the current slug when renaming a workspace to the same name', async () => {
    (prisma.workspace.findUnique as jest.Mock).mockResolvedValue({ id: 'ws_1' });
    await expect(generateUniqueSlug('Acme', 'ws_1')).resolves.toBe('acme');
  });

  it('adds a suffix when another workspace has the slug', async () => {
    (prisma.workspace.findUnique as jest.Mock).mockResolvedValue({ id: 'ws_other' });
    const slug = await generateUniqueSlug('Acme', 'ws_1');
    expect(slug).toMatch(/^acme-[a-z0-9]+$/);
    expect(slug).not.toBe('acme');
  });
});

describe('checkEnv', () => {
  const base = {
    DATABASE_URL: 'postgres://x',
    JWT_SECRET: 'a'.repeat(40),
    JWT_REFRESH_SECRET: 'b'.repeat(40),
  };

  it('reports missing required variables', () => {
    expect(checkEnv({ DATABASE_URL: 'postgres://x' }).missing).toEqual([
      'JWT_SECRET',
      'JWT_REFRESH_SECRET',
    ]);
  });

  it('passes with the required variables set', () => {
    expect(checkEnv(base).missing).toEqual([]);
  });

  it('warns when the two JWT secrets are identical', () => {
    const { warnings } = checkEnv({ ...base, JWT_REFRESH_SECRET: base.JWT_SECRET });
    expect(warnings.some((w) => w.includes('identical'))).toBe(true);
  });
});

describe('getTaskPermissions', () => {
  const task = { creatorId: 'creator', assigneeId: 'assignee' };

  it('gives the creator full rights', () => {
    expect(getTaskPermissions(task, 'creator', 'MEMBER')).toEqual({
      canEdit: true,
      canDelete: true,
      canChangeStatus: true,
    });
  });

  it('gives OWNER and ADMIN full rights on any task', () => {
    expect(getTaskPermissions(task, 'someone', 'OWNER').canEdit).toBe(true);
    expect(getTaskPermissions(task, 'someone', 'ADMIN').canDelete).toBe(true);
  });

  it('lets the assignee change status only', () => {
    expect(getTaskPermissions(task, 'assignee', 'MEMBER')).toEqual({
      canEdit: false,
      canDelete: false,
      canChangeStatus: true,
    });
  });

  it('gives other members no write rights', () => {
    expect(getTaskPermissions(task, 'someone', 'MEMBER')).toEqual({
      canEdit: false,
      canDelete: false,
      canChangeStatus: false,
    });
  });
});

describe('auth cookies', () => {
  const originalEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
  });

  it('clears cookies with SameSite=None and Secure in production (cross-site deploy)', () => {
    process.env.NODE_ENV = 'production';
    const res = { clearCookie: jest.fn() } as unknown as Response;

    clearTokenCookies(res);

    for (const name of ['access_token', 'refresh_token']) {
      expect(res.clearCookie).toHaveBeenCalledWith(
        name,
        expect.objectContaining({ httpOnly: true, secure: true, sameSite: 'none', path: '/' })
      );
    }
  });

  it('uses SameSite=Lax without Secure outside production', () => {
    process.env.NODE_ENV = 'development';
    expect(authCookieOptions()).toMatchObject({ secure: false, sameSite: 'lax' });
  });
});
