// ─────────────────────────────────────────
// Transactional email templates.
//
// Every value that comes from a user (names, workspace names, task titles)
// is HTML-escaped. Without this, anyone could create a workspace called
// e.g. `<a href="https://evil.example">Verify your account</a>` and send it,
// from our domain, to any address via an invite.
// ─────────────────────────────────────────

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);

/** Subjects are plain text, but strip line breaks and cap the length. */
const plainText = (value: unknown, maxLength = 120): string =>
  String(value ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, maxLength);

const BASE_URL = () => process.env.CLIENT_URL || 'http://localhost:3000';

export interface RenderedEmail {
  subject: string;
  html: string;
}

const button = (href: string, label: string, background = '#4f46e5') => `
  <a
    href="${escapeHtml(href)}"
    style="
      display: inline-block;
      background: ${background};
      color: white;
      padding: 12px 24px;
      border-radius: 8px;
      text-decoration: none;
      font-weight: bold;
      margin: 16px 0;
    "
  >
    ${escapeHtml(label)}
  </a>`;

// ── Invite ──
export interface InviteEmailInput {
  inviterName: string;
  workspaceName: string;
  inviteToken: string;
}

export function renderInviteEmail({ inviterName, workspaceName, inviteToken }: InviteEmailInput): RenderedEmail {
  const inviteUrl = `${BASE_URL()}/invite/${encodeURIComponent(inviteToken)}`;
  return {
    subject: plainText(`${inviterName} invited you to ${workspaceName}`),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color: #4f46e5;">You're invited to join ${escapeHtml(workspaceName)}!</h2>
        <p style="color: #6b7280;">
          ${escapeHtml(inviterName)} has invited you to collaborate on TaskFlow.
        </p>
        ${button(inviteUrl, 'Accept Invitation')}
        <p style="color: #9ca3af; font-size: 13px;">
          This invite expires in 24 hours.
          If you didn't expect this, you can ignore this email.
        </p>
      </div>
    `,
  };
}

// ── Welcome ──
export interface WelcomeEmailInput {
  name: string;
  workspaceName: string;
}

export function renderWelcomeEmail({ name, workspaceName }: WelcomeEmailInput): RenderedEmail {
  return {
    subject: plainText(`Welcome to TaskFlow, ${name}!`),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
        <h2 style="color: #4f46e5;">Welcome to TaskFlow! 🎉</h2>
        <p style="color: #6b7280;">
          Hi ${escapeHtml(name)}, you've successfully joined <strong>${escapeHtml(workspaceName)}</strong>.
        </p>
        <p style="color: #6b7280;">
          Start by creating your first project and inviting your team.
        </p>
        ${button(`${BASE_URL()}/dashboard`, 'Go to Dashboard')}
      </div>
    `,
  };
}

// ── Task assigned ──
export interface TaskAssignedEmailInput {
  assigneeName: string;
  assignerName: string;
  taskTitle: string;
  projectName: string;
  workspaceName: string;
  /** App-relative path, e.g. /projects/abc */
  taskUrl: string;
}

export function renderTaskAssignedEmail(input: TaskAssignedEmailInput): RenderedEmail {
  const { assigneeName, assignerName, taskTitle, projectName, workspaceName, taskUrl } = input;
  return {
    subject: plainText(`${assignerName} assigned you a task in ${projectName}`),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 20px;">
        <div style="text-align: center; margin-bottom: 24px;">
          <div style="background: #e0e7ff; color: #4f46e5; width: 48px; height: 48px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 24px; font-weight: bold;">
            📋
          </div>
        </div>
        <h2 style="color: #111827; text-align: center; margin-bottom: 8px;">New Task Assignment</h2>
        <p style="color: #4b5563; font-size: 16px; line-height: 1.5; text-align: center; margin-bottom: 24px;">
          Hi ${escapeHtml(assigneeName)},<br>
          <strong>${escapeHtml(assignerName)}</strong> just assigned you a new task in the
          <strong>${escapeHtml(projectName)}</strong> project (Workspace: ${escapeHtml(workspaceName)}).
        </p>
        <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; margin-bottom: 24px;">
          <p style="margin: 0; color: #111827; font-weight: 600; font-size: 16px;">
            ${escapeHtml(taskTitle)}
          </p>
        </div>
        <div style="text-align: center;">
          ${button(`${BASE_URL()}${taskUrl}`, 'View Task Board')}
        </div>
        <p style="color: #9ca3af; font-size: 13px; text-align: center; margin-top: 32px; border-top: 1px solid #e5e7eb; padding-top: 24px;">
          You're receiving this because you're a member of ${escapeHtml(workspaceName)} on TaskFlow.
        </p>
      </div>
    `,
  };
}

// ── Task due reminder ──
export interface TaskDueReminderEmailInput {
  assigneeName: string;
  taskTitle: string;
  projectName: string;
  workspaceName: string;
  taskUrl: string;
  /** Human-readable date, e.g. "June 3, 2026" */
  dueDate: string;
}

export function renderTaskDueReminderEmail(input: TaskDueReminderEmailInput): RenderedEmail {
  const { assigneeName, taskTitle, projectName, workspaceName, taskUrl, dueDate } = input;
  return {
    subject: plainText(`⚠️ Reminder: Task "${taskTitle}" is due tomorrow!`),
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 20px;">
        <div style="text-align: center; margin-bottom: 24px;">
          <div style="background: #fff7ed; color: #ea580c; width: 48px; height: 48px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 24px; font-weight: bold;">
            ⚠️
          </div>
        </div>
        <h2 style="color: #111827; text-align: center; margin-bottom: 8px;">Task Due Tomorrow</h2>
        <p style="color: #4b5563; font-size: 16px; line-height: 1.5; text-align: center; margin-bottom: 24px;">
          Hi ${escapeHtml(assigneeName)},<br>
          This is a friendly reminder that a task assigned to you in the project
          <strong>${escapeHtml(projectName)}</strong> (Workspace: ${escapeHtml(workspaceName)}) is due tomorrow,
          <strong>${escapeHtml(dueDate)}</strong>.
        </p>
        <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 16px; margin-bottom: 24px;">
          <p style="margin: 0; color: #92400e; font-weight: 600; font-size: 16px;">
            ${escapeHtml(taskTitle)}
          </p>
          <p style="margin: 4px 0 0 0; color: #b45309; font-size: 14px;">
            Due date: ${escapeHtml(dueDate)}
          </p>
        </div>
        <div style="text-align: center;">
          ${button(`${BASE_URL()}${taskUrl}`, 'View Task Board', '#ea580c')}
        </div>
        <p style="color: #9ca3af; font-size: 13px; text-align: center; margin-top: 32px; border-top: 1px solid #e5e7eb; padding-top: 24px;">
          You're receiving this because you're a member of ${escapeHtml(workspaceName)} on TaskFlow.
        </p>
      </div>
    `,
  };
}
