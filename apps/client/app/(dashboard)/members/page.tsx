"use client";

import { useState } from "react";
import {
  UserPlus,
  Crown,
  Shield,
  User,
  Loader2,
  Trash2,
  Mail,
  Copy,
  Check,
  Clock,
  Send,
} from "lucide-react";
import {
  useMembers,
  useInvites,
  useRemoveMember,
  useUpdateRole,
  useRevokeInvite,
} from "@/hooks/useMembers";
import { useAuthStore } from "@/store/authStore";
import { useToastStore } from "@/store/toastStore";
import InviteModal from "@/components/members/InviteModal";
import { cn } from "@/lib/utils";

const ROLE_CONFIG = {
  OWNER: {
    label: "Owner",
    icon: Crown,
    style: "bg-yellow-100 text-yellow-700",
  },
  ADMIN: {
    label: "Admin",
    icon: Shield,
    style: "bg-blue-100 text-blue-700",
  },
  MEMBER: {
    label: "Member",
    icon: User,
    style: "bg-gray-100 text-gray-700",
  },
};

export default function MembersPage() {
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  const { data: members, isLoading } = useMembers();
  const { data: invites } = useInvites();
  const { mutate: removeMember } = useRemoveMember();
  const { mutate: updateRole } = useUpdateRole();
  const { mutate: revokeInvite, isPending: isRevoking } = useRevokeInvite();
  const { user } = useAuthStore();
  const addToast = useToastStore((state) => state.addToast);

  // Find current user's role
  const currentMember = members?.find((m) => m.user.id === user?.id);
  const isOwner = currentMember?.role === "OWNER";
  const canManage = isOwner || currentMember?.role === "ADMIN";

  const handleCopyInvite = (token: string, inviteId: string) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const url = `${origin}/invite/${token}`;
    navigator.clipboard.writeText(url);
    setCopiedInviteId(inviteId);
    addToast("Invite link copied to clipboard!", "success");
    setTimeout(() => setCopiedInviteId(null), 2500);
  };

  const handleRevoke = (inviteId: string, email: string) => {
    if (confirm(`Revoke pending invite for ${email}?`)) {
      revokeInvite(inviteId, {
        onSuccess: () => addToast(`Invite for ${email} revoked`, "success"),
        onError: () => addToast("Failed to revoke invite", "error"),
      });
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="animate-spin text-indigo-600" size={32} />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Members</h1>
          <p className="text-gray-500 text-sm mt-1">
            {members?.length || 0} active member
            {members?.length !== 1 ? "s" : ""} in this workspace
          </p>
        </div>

        {/* Only OWNER/ADMIN can invite */}
        {canManage && (
          <button
            onClick={() => setIsInviteOpen(true)}
            className="flex items-center gap-2 bg-indigo-600 text-white px-4 py-2.5 rounded-xl text-sm font-semibold hover:bg-indigo-700 active:bg-indigo-800 shadow-sm transition-all cursor-pointer"
          >
            <UserPlus size={16} />
            Invite Member
          </button>
        )}
      </div>

      {/* Active Members List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            Workspace Members ({members?.length || 0})
          </h2>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
          <div className="divide-y divide-gray-100">
            {members?.map((member) => {
              const roleConfig = ROLE_CONFIG[member.role];
              const RoleIcon = roleConfig.icon;
              const isCurrentUser = member.user.id === user?.id;

              return (
                <div
                  key={member.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between px-6 py-4 hover:bg-gray-50/80 transition-colors gap-3"
                >
                  {/* Avatar + Info */}
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-indigo-100 rounded-full flex items-center justify-center shrink-0">
                      <span className="text-sm font-semibold text-indigo-700">
                        {member.user.name.charAt(0).toUpperCase()}
                      </span>
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-gray-900">
                          {member.user.name}
                        </p>
                        {isCurrentUser && (
                          <span className="text-[11px] bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full font-medium">
                            You
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-gray-500">{member.user.email}</p>
                    </div>
                  </div>

                  {/* Role + Actions */}
                  <div className="flex items-center gap-3 justify-end sm:justify-start">
                    {/* Role badge */}
                    <span
                      className={cn(
                        "flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full",
                        roleConfig.style,
                      )}
                    >
                      <RoleIcon size={12} />
                      {roleConfig.label}
                    </span>

                    {/* Role change (owner only, not for self, not for other owners) */}
                    {isOwner && !isCurrentUser && member.role !== "OWNER" && (
                      <select
                        value={member.role}
                        onChange={(e) =>
                          updateRole({ id: member.id, role: e.target.value })
                        }
                        className="text-xs border border-gray-200 rounded-lg px-2.5 py-1 text-gray-700 bg-white hover:border-gray-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                      >
                        <option value="MEMBER">Member</option>
                        <option value="ADMIN">Admin</option>
                      </select>
                    )}

                    {/* Remove button (owner only, not self, not other owners) */}
                    {isOwner && !isCurrentUser && member.role !== "OWNER" && (
                      <button
                        onClick={() => {
                          if (confirm(`Remove ${member.user.name}?`)) {
                            removeMember(member.id);
                          }
                        }}
                        className="text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors p-1.5 rounded-lg cursor-pointer"
                        title="Remove member"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Pending Invites Section (visible to owners & admins) */}
      {canManage && invites && invites.length > 0 && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wider flex items-center gap-2">
              <Clock size={13} className="text-amber-500" />
              Pending Invitations ({invites.length})
            </h2>
            <span className="text-xs text-gray-400">
              Direct links remain active for 24 hours
            </span>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden divide-y divide-gray-100">
            {invites.map((invite) => {
              const isCopied = copiedInviteId === invite.id;

              return (
                <div
                  key={invite.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between px-6 py-4 hover:bg-gray-50/80 transition-colors gap-3"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-amber-50 border border-amber-200 rounded-full flex items-center justify-center shrink-0">
                      <Mail size={16} className="text-amber-600" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-gray-900">
                          {invite.email}
                        </p>
                        <span className="text-[11px] bg-amber-50 border border-amber-200 text-amber-700 px-2 py-0.5 rounded-full font-medium">
                          Pending
                        </span>
                      </div>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Invited by {invite.invitedBy?.name || "Workspace Admin"}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 justify-end sm:justify-start">
                    <span className="text-xs bg-gray-100 text-gray-600 px-2.5 py-1 rounded-full font-medium">
                      Role: {invite.role}
                    </span>

                    {invite.token && (
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(invite.token!, invite.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                        title="Copy direct invite link"
                      >
                        {isCopied ? (
                          <>
                            <Check size={13} className="text-emerald-600" />
                            <span className="text-emerald-700 font-semibold">Copied!</span>
                          </>
                        ) : (
                          <>
                            <Copy size={13} />
                            <span>Copy Link</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleRevoke(invite.id, invite.email)}
                      disabled={isRevoking}
                      className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                      title="Revoke invite"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Invite Modal */}
      <InviteModal
        isOpen={isInviteOpen}
        onClose={() => setIsInviteOpen(false)}
      />
    </div>
  );
}
