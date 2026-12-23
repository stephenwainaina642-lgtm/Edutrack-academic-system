export interface NotificationItem {
  id: string;
  message: string;
  link: string | null;
  createdAt: string;
  read: boolean;
}

export interface NotificationList {
  unread: number;
  notifications: NotificationItem[];
}

/** Only in-app paths are followed. Anything else (another site, a protocol-relative address) is ignored. */
export function safeLink(link: string | null | undefined): string | null {
  if (!link || !link.startsWith("/") || link.startsWith("//") || link.includes("\\")) return null;
  return link;
}

/** "5 min ago", "Yesterday", or the date for older items. */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "";
  const mins = Math.floor((now.getTime() - then.getTime()) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export type DeliveryView = { label: string; tone: "ok" | "warn" | "bad" | "muted" };

/** What to show in the message history for one message. */
export function deliveryView(m: { channel: string; status: string; deliveryStatus: string | null }): DeliveryView {
  if (m.status === "OPTED_OUT") return { label: "Guardian opted out", tone: "muted" };
  if (m.status === "FAILED") return { label: "Failed", tone: "bad" };
  if (m.status === "DRY_RUN") return { label: "Recorded only", tone: "muted" };
  if (m.channel !== "SMS") return { label: "Sent", tone: "ok" };
  if (m.deliveryStatus === "DELIVERED") return { label: "Delivered", tone: "ok" };
  if (m.deliveryStatus === "FAILED") return { label: "Not delivered", tone: "bad" };
  return { label: "Sent, waiting for the network", tone: "warn" };
}
