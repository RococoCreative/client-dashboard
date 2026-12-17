// The dialog that adds a view or changes one: its name, the link someone pasted, a line on what it
// shows, who sees it, and whether it opens inside the hub. Nobody types an embed address: the link
// is read by viewFromLink (lib/links.ts), which knows each trusted tool's own. A link from anywhere
// else is still kept, as a card that opens in its own tab. The checks here only save a round trip
// with a plain line; the database checks are the real guard.
import { useState, type FormEvent } from "react";
import Button from "../ui/Button.tsx";
import Field from "../ui/Field.tsx";
import Modal from "../ui/Modal.tsx";
import Notice from "../ui/Notice.tsx";
import { checkboxClass, helpClass, inputClass, selectClass } from "../ui/forms.ts";
import { viewFromLink } from "../../lib/links.ts";
import { LINK_AUDIENCE_LABELS, LINK_PROVIDER_LABELS, keysOf, type ExternalLink, type LinkAudience, type LinkProvider } from "../../types/database.ts";

export interface ViewDraft {
  label: string;
  url: string;
  destination_note: string | null;
  provider: LinkProvider;
  embed_url: string | null;
  embed_is_public: boolean;
  audience: LinkAudience;
}

export default function ViewForm({
  link,
  saving,
  error,
  onSave,
  onClose,
}: {
  /** The view being changed, or null for a new one. */
  link: ExternalLink | null;
  saving: boolean;
  error: string;
  onSave: (draft: ViewDraft) => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState(link?.label ?? "");
  const [url, setUrl] = useState(link?.url ?? "");
  const [note, setNote] = useState(link?.destination_note ?? "");
  const [audience, setAudience] = useState<LinkAudience>(link?.audience ?? "admins");
  const [inside, setInside] = useState(link ? link.embed_is_public : true);
  const [problem, setProblem] = useState("");

  const view = viewFromLink(url);
  const canEmbed = Boolean(view?.embed_url);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!label.trim()) return setProblem("The view needs a name.");
    if (!view) return setProblem("Paste the full link, starting with https://.");
    setProblem("");
    onSave({
      label: label.trim(),
      url: view.url,
      destination_note: note.trim() || null,
      provider: view.provider,
      embed_url: view.embed_url,
      embed_is_public: canEmbed && inside,
      audience,
    });
  }

  function close() {
    if (!saving) onClose();
  }

  return (
    <Modal onClose={close} labelledBy="view-form-title" size="lg">
      <form onSubmit={submit} className="p-6" aria-labelledby="view-form-title">
        <h2 id="view-form-title" className="font-display text-lg text-heading">
          {link ? "Edit view" : "Add a view"}
        </h2>
        <div className="mt-4 space-y-4">
          <Field label="Name" htmlFor="view-label">
            <input id="view-label" type="text" autoFocus maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Link" htmlFor="view-url" hint="Paste the link to the spreadsheet, board, base or report.">
            <input id="view-url" type="text" inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} className={inputClass} />
          </Field>
          {view ? (
            <p className={helpClass} role="status">
              {canEmbed
                ? `${LINK_PROVIDER_LABELS[view.provider]}. This page can open inside the hub.`
                : view.provider === "other"
                  ? "This page opens in its own tab."
                  : `${LINK_PROVIDER_LABELS[view.provider]}. This kind of page opens in its own tab.`}
            </p>
          ) : null}
          <Field label="What it shows" htmlFor="view-note">
            <input id="view-note" type="text" maxLength={160} placeholder="A short line, such as Open deals by stage" value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Who sees it" htmlFor="view-audience" hint="Everyone also puts the link on Home and Resources for the whole team.">
            <select id="view-audience" value={audience} onChange={(e) => setAudience(e.target.value as LinkAudience)} className={selectClass}>
              {keysOf(LINK_AUDIENCE_LABELS).map((a) => <option key={a} value={a}>{LINK_AUDIENCE_LABELS[a]}</option>)}
            </select>
          </Field>
          {canEmbed ? (
            <div>
              <label className="flex items-center gap-2 text-[13px] text-ink tap:min-h-11">
                <input type="checkbox" className={checkboxClass} checked={inside} onChange={(e) => setInside(e.target.checked)} />
                <span>Open inside the hub</span>
              </label>
              <p className={helpClass}>
                The hub shows the page as its own tool serves it. A page shared by public link can be seen by anyone who has that link, in the hub or outside it. A page that is not public asks each person to sign in to it.
              </p>
            </div>
          ) : null}
        </div>
        {problem || error ? <Notice tone="error" className="mt-4">{problem || error}</Notice> : null}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving..." : link ? "Save" : "Add view"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
