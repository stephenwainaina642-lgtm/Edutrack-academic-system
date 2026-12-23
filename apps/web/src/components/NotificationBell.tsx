import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import type { NotificationList } from "../lib/notifications";
import { Icon } from "./Icon";

const POLL_MS = 60_000;

/** A bell with the number of unread notifications. Checks again every minute while the tab is visible. */
export function NotificationBell() {
  const [unread, setUnread] = useState(0);

  const check = useCallback(async () => {
    if (document.visibilityState === "hidden") return;
    try {
      const r = await api<NotificationList>("/notifications");
      setUnread(r.unread);
    } catch {
      /* a missed check is fine; try again next time */
    }
  }, []);

  useEffect(() => {
    void check();
    const timer = window.setInterval(() => void check(), POLL_MS);
    const onShow = () => void check();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("edutrack:notifications-changed", onShow);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("edutrack:notifications-changed", onShow);
    };
  }, [check]);

  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";
  return (
    <Link to="/notifications" className="bell" aria-label={label} title={label}>
      <Icon name="bell" />
      {unread > 0 && <span className="bell-count">{unread > 99 ? "99+" : unread}</span>}
    </Link>
  );
}
