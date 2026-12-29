import { useCallback, useEffect, useState } from "react";
import { api, nd } from "../api";
import { useApp } from "../state";
import { Modal } from "./ui";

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

export function AddToListModal({ pid, list, domain, onClose }: { pid: string; list: NoteList; domain: string; onClose: () => void }) {
  const { toast } = useApp();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const deny = list === "denylist";

  const submit = async () => {
    setBusy(true);
    try {
      await nd(`profiles/${pid}/${list}`, { method: "POST", body: { id: domain, active: true } });
      if (note.trim()) {
        await api(`/api/notes/${pid}/${list}/${encodeURIComponent(domain)}`, { method: "PUT", body: { note: note.trim() } });
      }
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
