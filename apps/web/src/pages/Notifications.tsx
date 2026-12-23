import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { errorMessage, useFetch } from "../lib/hooks";
import { safeLink, timeAgo, type NotificationList } from "../lib/notifications";
import { Notice } from "../components/ui";

const changed = () => window.dispatchEvent(new Event("edutrack:notifications-changed"));

export function Notifications() {
  const list = useFetch<NotificationList>("/notifications");
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  async function markRead(body: { ids?: string[]; all?: boolean }) {
    setError(null);
    try {
      await api("/notifications/read", { method: "POST", body: JSON.stringify(body) });
      changed();
      await list.reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  async function open(id: string, read: boolean, link: string | null) {
    if (!read) await markRead({ ids: [id] });
    const to = safeLink(link);
    if (to) navigate(to);
  }

  const items = list.data?.notifications ?? [];
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Notifications</h1>
          <p className="lead">Things that need your attention, such as reports to review and exeats waiting for approval.</p>
        </div>
        {list.data && list.data.unread > 0 && (
          <button className="ghost" onClick={() => void markRead({ all: true })}>
            Mark all as read
          </button>
        )}
      </div>
      {error && <Notice>{error}</Notice>}
      {list.error && <Notice>{list.error}</Notice>}
      <section className="panel">
        {list.loading && <p className="muted small">Loading...</p>}
        {list.data && items.length === 0 && <p className="empty">You are all caught up. New notifications will appear here.</p>}
        {items.length > 0 && (
          <ul className="notice-list">
            {items.map((n) => {
              const to = safeLink(n.link);
              return (
                <li key={n.id} className={n.read ? "" : "unread"}>
                  <button className="notice-row" onClick={() => void open(n.id, n.read, n.link)} aria-label={`${n.message}${to ? ". Open" : ""}`}>
                    <span className="notice-dot" aria-hidden="true" />
                    <span className="notice-text">{n.message}</span>
                    <span className="muted small">{timeAgo(n.createdAt)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
