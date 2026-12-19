import api from '../axios';

export const settingsApi = {
  updateProfile: (data: { name: string; email: string }) =>
    api.patch('/settings/profile', data).then((r) => r.data),

  // Proof of identity: the current password, or a Google ID token from
  // re-confirming with Google (for accounts created with Google sign-in)
  changePassword: (data: {
    currentPassword?: string;
    googleCredential?: string;
    newPassword: string;
    confirmPassword: string;
  }) => api.patch('/settings/password', data).then((r) => r.data),

  // Ends every session on every device, this one included
  logoutAllDevices: () => api.post('/auth/logout-all').then((r) => r.data),

  updateWorkspace: (data: { name: string; workspaceId: string }) =>
    api.patch('/settings/workspace', data).then((r) => r.data),

  deleteWorkspace: (data: {
    workspaceId: string;
    confirmName: string;
  }) => api.delete('/settings/workspace', { data }).then((r) => r.data),
};