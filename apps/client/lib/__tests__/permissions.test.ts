import { getTaskPermissions } from '@/lib/permissions';
import { getPendingInviteToken, postAuthRedirect } from '@/lib/invite';

describe('getTaskPermissions', () => {
  const task = { creator: { id: 'creator', name: 'C' }, assigneeId: 'assignee' };

  it('gives the creator full rights', () => {
    expect(getTaskPermissions(task, 'creator', 'MEMBER')).toEqual({
      canEdit: true,
      canDelete: true,
      canChangeStatus: true,
    });
  });

  it('gives workspace owners and admins full rights', () => {
    expect(getTaskPermissions(task, 'other', 'OWNER').canDelete).toBe(true);
    expect(getTaskPermissions(task, 'other', 'ADMIN').canEdit).toBe(true);
  });

  it('lets the assignee change status only', () => {
    expect(getTaskPermissions(task, 'assignee', 'MEMBER')).toEqual({
      canEdit: false,
      canDelete: false,
      canChangeStatus: true,
    });
  });

  it('gives other members view-only access', () => {
    expect(getTaskPermissions(task, 'other', 'MEMBER')).toEqual({
      canEdit: false,
      canDelete: false,
      canChangeStatus: false,
    });
  });

  it('gives nothing when the user is unknown', () => {
    expect(getTaskPermissions(task, undefined, 'OWNER').canChangeStatus).toBe(false);
  });

  it('prefers creatorId when the API includes it', () => {
    expect(getTaskPermissions({ ...task, creatorId: 'real-creator' }, 'real-creator', 'MEMBER').canEdit).toBe(true);
  });
});

describe('invite redirect helpers', () => {
  const token = 'a'.repeat(64);

  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  it('returns a valid invite token from the URL', () => {
    window.history.replaceState({}, '', `/register?inviteToken=${token}`);
    expect(getPendingInviteToken()).toBe(token);
    expect(postAuthRedirect('/dashboard')).toBe(`/invite/${token}`);
  });

  it('ignores a malformed token', () => {
    window.history.replaceState({}, '', '/login?inviteToken=../../evil');
    expect(getPendingInviteToken()).toBeNull();
    expect(postAuthRedirect('/dashboard')).toBe('/dashboard');
  });

  it('falls back to the default path without a token', () => {
    expect(postAuthRedirect('/create-workspace')).toBe('/create-workspace');
  });
});
