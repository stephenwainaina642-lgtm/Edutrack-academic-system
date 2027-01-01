import { useState } from "react";
import { roleLabel, type Role } from "../lib/auth";
import { Notice } from "./ui";

export const inviteUrl = (token: string) => `${window.location.origin}/accept-invite?token=${encodeURIComponent(token)}`;

const longDate = (s: string) => new Date(s).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

/** The message to send a new member of staff along with their link. */
export function inviteMessage(school: string, firstName: string, role: Role, token: string, expiresAt: string): string {
  return `Hello ${firstName}, you have been invited to join ${school} on EduTrack as ${roleLabel(role)}. Open this link to choose your password and sign in (it works once and expires on ${longDate(expiresAt)}):\n${inviteUrl(token)}`;
}

/** The link for a new member of staff, with the quickest ways to send it. It is shown once, so it can be copied here. */
export function InviteLinkCard({
  school,
  firstName,
  email,
  role,
  token,
  expiresAt,
  onClose,
}: {
  school: string;
  firstName: string;
  email: string;
  role: Role;
  token: string;
  expiresAt: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState<"link" | "message" | null>(null);
  const url = inviteUrl(token);
  const message = inviteMessage(school, firstName, role, token, expiresAt);

  async function copy(what: "link" | "message") {
    try {
      await navigator.clipboard.writeText(what === "link" ? url : message);
      setCopied(what);
    } catch {
      /* clipboard blocked: the link is on screen to copy by hand */
    }
  }

  return (
    <Notice kind="ok">
      <strong>
        Invitation ready for {firstName} ({roleLabel(role)})
      </strong>
      <input className="linkbox" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label="Invitation link" />
      <p className="small">
        Send this to {email} privately. It works once and expires on {longDate(expiresAt)}. It is shown only now, but you can issue a new one from the
        invitations list.
      </p>
      <div className="toolbar" style={{ margin: 0 }}>
        <button onClick={() => void copy("link")}>{copied === "link" ? "Link copied" : "Copy link"}</button>
        <button className="ghost" onClick={() => void copy("message")}>
          {copied === "message" ? "Message copied" : "Copy message"}
        </button>
        <a className="button ghost" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer noopener">
          WhatsApp
        </a>
        <a className="button ghost" href={`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Your EduTrack account at ${school}`)}&body=${encodeURIComponent(message)}`}>
          Email
        </a>
        <button className="ghost" onClick={onClose}>
          Done
        </button>
      </div>
    </Notice>
  );
}
