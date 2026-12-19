"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  X,
  Send,
  Copy,
  Check,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Link as LinkIcon,
} from "lucide-react";
import { useSendInvite } from "@/hooks/useMembers";
import { useToastStore } from "@/store/toastStore";

const InviteSchema = z.object({
  email: z.string().email("Invalid email address"),
  role: z.enum(["ADMIN", "MEMBER"]),
});

type InviteInput = z.infer<typeof InviteSchema>;

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export default function InviteModal({ isOpen, onClose }: Props) {
  const [serverError, setServerError] = useState("");
  const [successInfo, setSuccessInfo] = useState<{
    message: string;
    emailSent: boolean;
    isSandbox?: boolean;
    email: string;
  } | null>(null);
  const [inviteLink, setInviteLink] = useState("");
  const [lastRole, setLastRole] = useState("MEMBER");
  const [copied, setCopied] = useState(false);

  const { mutateAsync: sendInviteAsync, isPending } = useSendInvite();
  const addToast = useToastStore((state) => state.addToast);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<InviteInput>({
    resolver: zodResolver(InviteSchema),
    defaultValues: { role: "MEMBER" },
  });

  const onSubmit = async (data: InviteInput) => {
    try {
      setServerError("");
      setSuccessInfo(null);
      setInviteLink("");
      setCopied(false);
      setLastRole(data.role);

      const res = await sendInviteAsync(data);

      setSuccessInfo({
        message: res.message,
        emailSent: res.emailSent,
        isSandbox: res.isSandboxLimitation,
        email: data.email,
      });

      if (res.inviteUrl) {
        setInviteLink(res.inviteUrl);
      }

      if (res.emailSent) {
        addToast(`Invite email sent to ${data.email}`, "success");
      } else {
        addToast("Invite created! Copy the link to share directly.", "info");
      }

      reset();
    } catch (error: any) {
      const msg =
        error.response?.data?.message ||
        error.response?.data?.error?.message ||
        "Failed to send invite";
      setServerError(msg);
      addToast(msg, "error");
    }
  };

  const handleCopyLink = () => {
    if (inviteLink) {
      navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      addToast("Invite link copied to clipboard!", "success");
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleClose = () => {
    if (isPending) return;
    reset();
    setServerError("");
    setSuccessInfo(null);
    setInviteLink("");
    setCopied(false);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fade-in"
      onClick={handleClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl border border-gray-100 w-full max-w-md overflow-hidden animate-slide-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-gray-100 bg-gray-50/50">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Invite Team Member</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Add collaborators to this workspace with customized roles
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isPending}
            className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-4">
          {/* Server Error Alert */}
          {serverError && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-xl p-3.5 flex items-start gap-2.5">
              <AlertCircle size={18} className="text-red-500 mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold text-red-900">Could not send invite</p>
                <p className="text-xs text-red-600 mt-0.5">{serverError}</p>
              </div>
            </div>
          )}

          {/* Success Alerts */}
          {successInfo && (
            <div className="space-y-3">
              {successInfo.emailSent ? (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm rounded-xl p-3.5 flex items-start gap-2.5">
                  <CheckCircle2 size={18} className="text-emerald-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-emerald-900">
                      Invitation Email Dispatched!
                    </p>
                    <p className="text-xs text-emerald-700 mt-0.5">
                      An invitation has been emailed to <strong>{successInfo.email}</strong>.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 text-sm rounded-xl p-3.5 flex items-start gap-2.5">
                  <AlertCircle size={18} className="text-amber-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold text-amber-900">
                      Invite Created Successfully
                    </p>
                    <p className="text-xs text-amber-700 mt-0.5 leading-relaxed">
                      {successInfo.isSandbox
                        ? "Email service is in test mode (onboarding@resend.dev), so automated delivery to external emails is restricted. Please copy the direct invite link below and send it to them directly!"
                        : "Email could not be delivered directly. You can share the direct invite link below!"}
                    </p>
                  </div>
                </div>
              )}

              {/* Direct Invite Link Box */}
              {inviteLink && (
                <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-indigo-900 flex items-center gap-1.5">
                      <LinkIcon size={13} /> Direct Join Link (Valid 24h)
                    </span>
                    <span className="text-[11px] bg-indigo-100 text-indigo-700 font-medium px-2 py-0.5 rounded-full">
                      {lastRole}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={inviteLink}
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      className="flex-1 bg-white border border-indigo-200 rounded-lg px-3 py-1.5 text-xs text-gray-800 font-mono select-all focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white rounded-lg text-xs font-medium transition-colors shadow-sm shrink-0 cursor-pointer"
                    >
                      {copied ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
                      <span>{copied ? "Copied!" : "Copy"}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Email input */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
              Email Address
            </label>
            <input
              {...register("email")}
              type="email"
              disabled={isPending}
              placeholder="colleague@example.com"
              className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent disabled:bg-gray-50 disabled:text-gray-400 transition-all"
            />
            {errors.email && (
              <p className="text-red-500 text-xs mt-1.5 font-medium">
                {errors.email.message}
              </p>
            )}
          </div>

          {/* Role select */}
          <div>
            <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-1.5">
              Workspace Role
            </label>
            <select
              {...register("role")}
              disabled={isPending}
              className="w-full px-3.5 py-2.5 border border-gray-300 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white disabled:bg-gray-50 disabled:text-gray-400 transition-all cursor-pointer"
            >
              <option value="MEMBER">Member — can view, create and edit tasks</option>
              <option value="ADMIN">Admin — can manage tasks and invite members</option>
            </select>
          </div>

          {/* Actions */}
          <div className="flex gap-3 pt-3">
            <button
              type="button"
              onClick={handleClose}
              disabled={isPending}
              className="flex-1 px-4 py-2.5 border border-gray-300 rounded-xl text-sm font-semibold text-gray-700 hover:bg-gray-50 active:bg-gray-100 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {successInfo ? "Done" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 text-white rounded-xl text-sm font-semibold shadow-md shadow-indigo-200 hover:shadow-indigo-300 disabled:opacity-60 disabled:cursor-not-allowed transition-all cursor-pointer"
            >
              {isPending ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Sending Invite...</span>
                </>
              ) : (
                <>
                  <Send size={15} />
                  <span>Send Invite</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
