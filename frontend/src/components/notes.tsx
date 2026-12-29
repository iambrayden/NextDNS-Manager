import { useCallback, useEffect, useState } from "react";
import { api, nd, qs, type Envelope, type LogEntry } from "../api";
import { useApp } from "../state";
import { Modal, timeAgo } from "./ui";

export type NoteList = "denylist" | "allowlist";
export type Notes = Record<string, { note: string; updatedAt: number }>;

export function useNotes(pid: string, list: NoteList) {
  const { toast } = useApp();
  const [notes, setNotes] = useState<Notes>({});

  useEffect(() => {
    let live = true;
    api<{ data: Notes }>(`/api/notes/${pid}/${list}`)
      .then((r) => live && setNotes(r.data))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [pid, list]);

  const save = useCallback(
    async (domain: string, note: string) => {
      try {
        const r = await api<{ data: Notes }>(`/api/notes/${pid}/${list}/${encodeURIComponent(domain)}`, { method: "PUT", body: { note } });
        setNotes(r.data);
        return true;
      } catch (e) {
        toast((e as Error).message, "error");
        return false;
      }
    },
    [pid, list, toast],
  );

  return { notes, save };
}

export interface BlockInfo {
  reasons: string[];
  blockedAt: string | null;
}
export type BlockContext = Record<string, BlockInfo & { checkedAt: number }>;

function covers(listed: string, queried: string) {
  return queried === listed || queried.endsWith(`.${listed}`);
}

export async function findBlock(pid: string, domain: string): Promise<BlockInfo> {
  const res = await nd<Envelope<LogEntry[]>>(`profiles/${pid}/logs${qs({ search: domain, status: "blocked", limit: 100 })}`);
  const hits = res.data.filter((e) => covers(domain, e.domain.toLowerCase().replace(/\.$/, "")));
  const reasons = [...new Set(hits.flatMap((e) => (e.reasons ?? []).map((r) => r.name)))];
  return { reasons, blockedAt: hits[0]?.timestamp ?? null };
}

export async function saveBlock(pid: string, domain: string, info: BlockInfo | null) {
  return api<{ data: BlockContext }>(`/api/block-context/${pid}/${encodeURIComponent(domain)}`, {
    method: "PUT",
    body: info ? { reasons: info.reasons, blockedAt: info.blockedAt } : { reasons: null },
  });
}

export function useBlockContext(pid: string, enabled: boolean, domains: string[]) {
  const [context, setContext] = useState<BlockContext>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api<{ data: BlockContext }>(`/api/block-context/${pid}`)
      .then((r) => {
        if (!live) return;
        setContext(r.data);
        setLoaded(true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [pid, enabled]);

  const key = domains.join(",");
  useEffect(() => {
    if (!enabled || !loaded) return;
    const missing = domains.filter((d) => !context[d]).slice(0, BACKFILL_LIMIT);
    if (!missing.length) return;
    let live = true;
    (async () => {
      for (const d of missing) {
        if (!live) return;
        try {
          const info = await findBlock(pid, d);
          const r = await saveBlock(pid, d, info);
          if (live) setContext(r.data);
        } catch {
          return;
        }
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, enabled, loaded, key]);

  const forget = useCallback(
    async (domain: string) => {
      try {
        setContext((await saveBlock(pid, domain, null)).data);
      } catch {
        return;
      }
    },
    [pid],
  );

  return { context, forget };
}

const BACKFILL_LIMIT = 30;

export function BlockedBy({ info }: { info?: BlockInfo }) {
  if (!info) return null;
  if (!info.reasons.length) return <span className="entry-block muted">No block found in the logs</span>;
  return (
    <span className="entry-block">
      Was blocked by <strong>{info.reasons.join(", ")}</strong>
      {info.blockedAt && <span className="muted"> · {timeAgo(info.blockedAt)}</span>}
    </span>
  );
}

export function NoteEditor({ initial, onSave, onCancel }: { initial: string; onSave: (note: string) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  return (
    <form
      className="row gap-s note-editor"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(value.trim());
      }}
    >
      <input
        autoFocus
        className="grow"
        value={value}
        maxLength={1000}
        placeholder="Why is this here?"
        aria-label="Note"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
      />
      <button className="btn small primary">Save</button>
      <button type="button" className="btn small" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

export function AddToListModal({
  pid,
  list,
  domain,
  block,
  onClose,
}: {
  pid: string;
  list: NoteList;
  domain: string;
  block?: BlockInfo;
  onClose: () => void;
}) {
  const { toast } = useApp();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<BlockInfo | undefined>(block);
  const deny = list === "denylist";

  useEffect(() => {
    if (deny || block) return;
    let live = true;
    findBlock(pid, domain)
      .then((info) => live && setFound(info))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [pid, domain, deny, block]);

  const submit = async () => {
    setBusy(true);
    try {
      await nd(`profiles/${pid}/${list}`, { method: "POST", body: { id: domain, active: true } });
      if (note.trim()) {
        await api(`/api/notes/${pid}/${list}/${encodeURIComponent(domain)}`, { method: "PUT", body: { note: note.trim() } });
      }
      if (!deny && found) await saveBlock(pid, domain, found).catch(() => undefined);
      toast(`${domain} added to the ${list}`);
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`${deny ? "Block" : "Allow"} ${domain}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className={`btn ${deny ? "danger" : "primary"}`} disabled={busy} onClick={submit}>
            {deny ? "Add to denylist" : "Add to allowlist"}
          </button>
        </>
      }
    >
      <form
        className="stack gap-xs"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {!deny && (
          <div className="pad-bottom">
            {found ? <BlockedBy info={found} /> : <span className="entry-block muted">Looking up what blocked it…</span>}
          </div>
        )}
        <span className="small muted">Reason (optional)</span>
        <input
          autoFocus
          value={note}
          maxLength={1000}
          placeholder={deny ? "e.g. Tracking from the smart TV" : "e.g. Needed for the bank app to log in"}
          onChange={(e) => setNote(e.target.value)}
        />
      </form>
    </Modal>
  );
}
