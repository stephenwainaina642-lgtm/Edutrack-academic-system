import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Icon } from "../components/Icon";
import { Notice } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errorMessage, useFetch } from "../lib/hooks";
import { parseMarkdown, type Inline } from "../lib/markdown";

interface Turn {
  role: "user" | "assistant";
  content: string;
  looked?: string[];
}

const LOOKED: Record<string, string> = {
  school_snapshot: "school overview",
  list_exams: "examination list",
  exam_results: "examination results",
  learners_needing_support: "learners needing support",
  subject_trend: "subject trend",
  learner_record: "learner record",
};

const inline = (parts: Inline[]) => parts.map((p, i) => (p.bold ? <strong key={i}>{p.text}</strong> : <span key={i}>{p.text}</span>));

function Answer({ text }: { text: string }) {
  return (
    <>
      {parseMarkdown(text).map((b, i) =>
        b.type === "p" ? (
          <p key={i}>{inline(b.inline)}</p>
        ) : b.type === "ul" ? (
          <ul key={i}>
            {b.items.map((it, j) => (
              <li key={j}>{inline(it)}</li>
            ))}
          </ul>
        ) : (
          <ol key={i}>
            {b.items.map((it, j) => (
              <li key={j}>{inline(it)}</li>
            ))}
          </ol>
        ),
      )}
    </>
  );
}

/** Ask questions about this school's own results in plain language. Read-only: it never changes marks or records. */
export function Assistant() {
  const { user } = useAuth();
  const status = useFetch<{ configured: boolean; suggestions: string[] }>("/assistant/status");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns, busy]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const next: Turn[] = [...turns, { role: "user", content: q }];
    setTurns(next);
    setText("");
    setError(null);
    setBusy(true);
    try {
      const r = await api<{ answer: string; toolsUsed: string[] }>("/assistant/chat", {
        method: "POST",
        body: JSON.stringify({ messages: next.map(({ role, content }) => ({ role, content })) }),
      });
      const looked = [...new Set(r.toolsUsed.map((t) => LOOKED[t]).filter(Boolean))];
      setTurns([...next, { role: "assistant", content: r.answer, looked }]);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void ask(text);
  }
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void ask(text);
    }
  }

  const ready = status.data?.configured !== false;

  return (
    <>
      <div className="page-head">
        <div>
          <h2>School assistant</h2>
          <p className="muted" style={{ margin: 0 }}>
            Ask about {user?.school?.name ?? "your school"} in plain language. It reads your published results, learners and marking progress, then explains what it finds and suggests what to do.
          </p>
        </div>
        {turns.length > 0 && (
          <button className="ghost" onClick={() => (setTurns([]), setError(null))}>
            New conversation
          </button>
        )}
      </div>

      {status.data && !status.data.configured && (
        <Notice>The assistant is not switched on for this EduTrack installation yet. EduTrack needs to add its connection key, then it will work here.</Notice>
      )}

      <section className="chat" aria-live="polite">
        {turns.length === 0 && (
          <div className="chat-empty">
            <div className="chat-badge">
              <Icon name="spark" size={22} />
            </div>
            <h3>What would you like to know?</h3>
            <p className="muted">It only sees your school, and it never changes marks or records.</p>
            <div className="chat-suggest">
              {(status.data?.suggestions ?? []).map((s) => (
                <button key={s} className="ghost" disabled={!ready || busy} onClick={() => void ask(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t, i) => (
          <div key={i} className={`bubble ${t.role}`}>
            {t.role === "assistant" && (
              <span className="bubble-badge" aria-hidden="true">
                <Icon name="spark" size={15} />
              </span>
            )}
            <div className="bubble-body">
              {t.role === "assistant" ? <Answer text={t.content} /> : <p>{t.content}</p>}
              {t.looked && t.looked.length > 0 && <div className="looked">Read: {t.looked.join(", ")}</div>}
            </div>
          </div>
        ))}

        {busy && (
          <div className="bubble assistant">
            <span className="bubble-badge" aria-hidden="true">
              <Icon name="spark" size={15} />
            </span>
            <div className="bubble-body muted">Reading your school&rsquo;s data...</div>
          </div>
        )}
        {error && <Notice>{error}</Notice>}
        <div ref={endRef} />
      </section>

      <form className="composer" onSubmit={submit}>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder="Ask about results, classes, subjects or learners"
          rows={2}
          maxLength={4000}
          disabled={!ready}
          aria-label="Your question"
        />
        <button disabled={!ready || busy || !text.trim()}>{busy ? "Working..." : "Ask"}</button>
      </form>
      <p className="muted small">The assistant can make mistakes. Check important figures against Results before you act on them.</p>
    </>
  );
}
