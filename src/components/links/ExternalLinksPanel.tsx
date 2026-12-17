// The company's links to its own outside tools, for an admin on Resources > Links: what each link
// is called, where it goes, what it is for, its category (which also repeats it on that section's
// page), who sees it, its order, and whether it is a public share view that may be embedded. Links are rows the company keeps (rule 12). The checks here only save
// a round trip with a plain message; the database checks are the real guard, and who sees a link
// is enforced by RLS on its audience, never by a screen. Each link reads as text first; its pencil
// opens the fields in place, one link at a time, with Remove beside Done. Every change saves on its
// own.
//
// Settings > Connections opens the same editor from one tool's card (Monday's) with onlyProvider:
// it then lists only that tool's links, adds new ones as that tool, offers no tool picker, and sits
// bare inside the card's panel, which carries the heading.
import { useState, type FormEvent } from "react";
import { Plus } from "lucide-react";
import Badge from "../ui/Badge.tsx";
import BlurInput from "../ui/BlurInput.tsx";
import Button from "../ui/Button.tsx";
import ConfirmDialog from "../ui/ConfirmDialog.tsx";
import EditRow from "../ui/EditRow.tsx";
import Field from "../ui/Field.tsx";
import Notice from "../ui/Notice.tsx";
import Section from "../ui/Section.tsx";
import SkeletonRows from "../ui/SkeletonRows.tsx";
import { checkboxClass, helpClass, inputClass, labelClass, selectClass } from "../ui/forms.ts";
import { eyebrowLabelClass, itemTitleClass, metaClass, secondaryClass } from "../ui/type.ts";
import { useAsync } from "../../hooks/useAsync.ts";
import { errorMessage } from "../../lib/errors.ts";
import { LINK_GROUPS, LINK_GROUP_LABELS, groupLinks, isEmbedAllowed } from "../../lib/links.ts";
import { createExternalLink, deleteExternalLink, listExternalLinks, updateExternalLink, type ExternalLinkPatch } from "../../services/externalLinks.ts";
import { LINK_AUDIENCE_LABELS, LINK_PROVIDER_LABELS, keysOf, type ExternalLink, type LinkAudience, type LinkNavGroup, type LinkProvider } from "../../types/database.ts";

const HTTPS_ONLY = "Links must start with https://.";
const NEEDS_LABEL = "The link needs a label.";
const NEEDS_EMBED = "Add the share view's embed link first.";
const EMBED_HOST = "An embed link must be a Google Sheets, Airtable, Looker Studio or Monday share view.";
const cellInput = `${inputClass} mt-1 py-1.5 text-[13px]`;
const cellSelect = `${selectClass} mt-1 py-1.5 text-[13px]`;

function isHttps(url: string): boolean {
  return /^https:\/\//.test(url.trim());
}

// A small caption over a control whose accessible name comes from its own aria-label.
function Caption({ children }: { children: string }) {
  return <span className={labelClass} aria-hidden>{children}</span>;
}

// A link as text: its label, what it is for, where it goes, and who sees it.
function LinkSummary({ link }: { link: ExternalLink }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={`min-w-0 [overflow-wrap:anywhere] ${itemTitleClass}`}>{link.label}</span>
        <Badge tone="neutral">{LINK_AUDIENCE_LABELS[link.audience]}</Badge>
        {link.embed_is_public ? <Badge tone="accent">Public embed</Badge> : null}
      </div>
      {link.destination_note ? <p className={`mt-0.5 ${secondaryClass}`}>{link.destination_note}</p> : null}
      <p className={`mt-0.5 truncate ${metaClass}`} title={link.url}>
        {link.url}
        <span className="px-1.5" aria-hidden>·</span>
        {LINK_PROVIDER_LABELS[link.provider]}
        <span className="px-1.5" aria-hidden>·</span>
        <span className="tnum">Order {link.sort_order}</span>
      </p>
    </>
  );
}

function LinkRow({
  link,
  editing,
  onEdit,
  onSaved,
  onError,
  onRemove,
  onDone,
  fixedProvider,
}: {
  /** True when the editor is limited to one tool, so a link's tool is not offered for change. */
  fixedProvider: boolean;
  editing: boolean;
  onEdit: () => void;
  onDone: () => void;
  link: ExternalLink;
  onSaved: (link: ExternalLink) => void;
  onError: (message: string) => void;
  onRemove: () => void;
}) {
  // True when the change landed, false once the panel shows why not.
  async function save(patch: ExternalLinkPatch): Promise<boolean> {
    try {
      onSaved(await updateExternalLink(link.id, patch));
      onError("");
      return true;
    } catch (err) {
      onError(errorMessage(err));
      return false;
    }
  }

  // A value that breaks a rule is refused with the reason, and the box goes back to what is stored.
  function refuse(message: string): false {
    onError(message);
    return false;
  }

  function saveUrl(next: string) {
    if (!isHttps(next)) return refuse(HTTPS_ONLY);
    return save({ url: next.trim() });
  }

  function saveEmbedUrl(next: string) {
    const value = next.trim();
    if (!value) return save({ embed_url: null, embed_is_public: false });
    if (!isHttps(value)) return refuse(HTTPS_ONLY);
    if (!isEmbedAllowed(value)) return refuse(EMBED_HOST);
    return save({ embed_url: value });
  }

  function saveOrder(next: string) {
    const value = Number.parseInt(next, 10);
    if (!Number.isFinite(value)) return refuse("The order is a whole number.");
    return save({ sort_order: value });
  }

  function toggleEmbed(on: boolean) {
    if (on && !link.embed_url) return onError(NEEDS_EMBED);
    void save({ embed_is_public: on });
  }

  const noEmbed = !link.embed_url;
  return (
    <EditRow
      as="li"
      className="py-3"
      display={<LinkSummary link={link} />}
      editLabel={`Edit ${link.label}`}
      editing={editing}
      onEdit={onEdit}
      onDone={onDone}
      footer={<Button variant="danger" size="sm" aria-label={`Remove ${link.label}`} onClick={onRemove}>Remove</Button>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <Caption>Label</Caption>
          <BlurInput value={link.label} required ariaLabel={`Label for ${link.label}`} onSave={(next) => save({ label: next.trim() })} className={`${cellInput} font-medium`} />
        </label>
        <label className="block">
          <Caption>Link</Caption>
          <BlurInput value={link.url} required ariaLabel={`Link for ${link.label}`} onSave={saveUrl} className={cellInput} />
        </label>
        <label className="block">
          <Caption>What it is for</Caption>
          <BlurInput value={link.destination_note ?? ""} ariaLabel={`What ${link.label} is for`} onSave={(next) => save({ destination_note: next.trim() || null })} className={cellInput} />
        </label>
        <label className="block">
          <Caption>Embed link</Caption>
          <BlurInput value={link.embed_url ?? ""} placeholder="https://" ariaLabel={`Embed link for ${link.label}`} onSave={saveEmbedUrl} className={cellInput} />
        </label>
      </div>
      <div className={`mt-3 grid grid-cols-2 gap-3 ${fixedProvider ? "sm:grid-cols-3" : "sm:grid-cols-4"}`}>
        <label className="block">
          <Caption>Category</Caption>
          <select value={link.nav_group} aria-label={`Category for ${link.label}`} onChange={(e) => void save({ nav_group: e.target.value as LinkNavGroup })} className={cellSelect}>
            {LINK_GROUPS.map((group) => <option key={group} value={group}>{LINK_GROUP_LABELS[group]}</option>)}
          </select>
        </label>
        <label className="block">
          <Caption>Who sees it</Caption>
          <select value={link.audience} aria-label={`Who sees ${link.label}`} onChange={(e) => void save({ audience: e.target.value as LinkAudience })} className={cellSelect}>
            {keysOf(LINK_AUDIENCE_LABELS).map((audience) => <option key={audience} value={audience}>{LINK_AUDIENCE_LABELS[audience]}</option>)}
          </select>
        </label>
        {fixedProvider ? null : (
          <label className="block">
            <Caption>Tool</Caption>
            <select value={link.provider} aria-label={`Tool for ${link.label}`} onChange={(e) => void save({ provider: e.target.value as LinkProvider })} className={cellSelect}>
              {keysOf(LINK_PROVIDER_LABELS).map((provider) => <option key={provider} value={provider}>{LINK_PROVIDER_LABELS[provider]}</option>)}
            </select>
          </label>
        )}
        <label className="block">
          <Caption>Order</Caption>
          <BlurInput type="number" value={String(link.sort_order)} required ariaLabel={`Order for ${link.label}`} onSave={saveOrder} className={`${cellInput} tnum`} />
        </label>
      </div>
      <div className="mt-3 flex items-start justify-between gap-3">
        <div>
          {/* aria-disabled rather than disabled, so a click explains why instead of doing nothing. */}
          <label className={`flex items-center gap-2 text-[13px] text-ink ${noEmbed ? "opacity-60" : ""} tap:min-h-11`}>
            <input
              type="checkbox"
              className={checkboxClass}
              checked={link.embed_is_public}
              aria-disabled={noEmbed}
              aria-label={`Show as a public embed for ${link.label}`}
              onChange={(e) => toggleEmbed(e.target.checked)}
            />
            <span>Show as a public embed</span>
          </label>
          <p className={`${helpClass} mt-1`}>Only for a view the board owner has shared publicly. Anyone with that link can see what it shows, including data hidden from the view.</p>
        </div>
      </div>
    </EditRow>
  );
}

function AddLinkForm({ onAdd, onlyProvider }: { onAdd: (draft: { label: string; url: string; destination_note: string | null; nav_group: LinkNavGroup; audience: LinkAudience; provider: LinkProvider }) => Promise<boolean>; onlyProvider?: LinkProvider }) {
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [note, setNote] = useState("");
  const [navGroup, setNavGroup] = useState<LinkNavGroup>("home");
  const [audience, setAudience] = useState<LinkAudience>("everyone");
  const [provider, setProvider] = useState<LinkProvider>(onlyProvider ?? "other");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const added = await onAdd({ label, url, destination_note: note.trim() || null, nav_group: navGroup, audience, provider: onlyProvider ?? provider });
    setBusy(false);
    if (added) {
      setLabel("");
      setUrl("");
      setNote("");
    }
  }

  return (
    <form onSubmit={submit} aria-label="Add a link" className="mt-4 border-t border-line pt-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Label" htmlFor="new-link-label">
          <input id="new-link-label" type="text" value={label} onChange={(e) => setLabel(e.target.value)} className={cellInput} />
        </Field>
        <Field label="Link" htmlFor="new-link-url">
          <input id="new-link-url" type="text" inputMode="url" value={url} placeholder="https://" onChange={(e) => setUrl(e.target.value)} className={cellInput} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="What it is for" htmlFor="new-link-note">
            <input id="new-link-note" type="text" value={note} placeholder="A short line, such as Open tasks for active jobs" onChange={(e) => setNote(e.target.value)} className={cellInput} />
          </Field>
        </div>
      </div>
      <div className={`mt-3 grid grid-cols-2 items-end gap-3 ${onlyProvider ? "sm:grid-cols-3" : "sm:grid-cols-4"}`}>
        <Field label="Category" htmlFor="new-link-section">
          <select id="new-link-section" value={navGroup} onChange={(e) => setNavGroup(e.target.value as LinkNavGroup)} className={cellSelect}>
            {LINK_GROUPS.map((group) => <option key={group} value={group}>{LINK_GROUP_LABELS[group]}</option>)}
          </select>
        </Field>
        <Field label="Who sees it" htmlFor="new-link-audience">
          <select id="new-link-audience" value={audience} onChange={(e) => setAudience(e.target.value as LinkAudience)} className={cellSelect}>
            {keysOf(LINK_AUDIENCE_LABELS).map((a) => <option key={a} value={a}>{LINK_AUDIENCE_LABELS[a]}</option>)}
          </select>
        </Field>
        {onlyProvider ? null : (
          <Field label="Tool" htmlFor="new-link-provider">
            <select id="new-link-provider" value={provider} onChange={(e) => setProvider(e.target.value as LinkProvider)} className={cellSelect}>
              {keysOf(LINK_PROVIDER_LABELS).map((p) => <option key={p} value={p}>{LINK_PROVIDER_LABELS[p]}</option>)}
            </select>
          </Field>
        )}
        <Button type="submit" variant="secondary" disabled={busy}>
          <Plus size={14} aria-hidden /> Add link
        </Button>
      </div>
    </form>
  );
}

export default function ExternalLinksPanel({ companyId, onlyProvider }: { companyId: string; onlyProvider?: LinkProvider }) {
  const state = useAsync(() => listExternalLinks(companyId), [companyId]);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<ExternalLink | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  // One link open at a time.
  const [openId, setOpenId] = useState<string | null>(null);

  // Every link of the company, for the order a new one takes; the ones on show, for the list.
  const links = state.data ?? [];
  const shown = onlyProvider ? links.filter((l) => l.provider === onlyProvider) : links;

  async function add(draft: { label: string; url: string; destination_note: string | null; nav_group: LinkNavGroup; audience: LinkAudience; provider: LinkProvider }): Promise<boolean> {
    const label = draft.label.trim();
    const problem = !label ? NEEDS_LABEL : !isHttps(draft.url) ? HTTPS_ONLY : "";
    if (problem) {
      setError(problem);
      return false;
    }
    const highest = Math.max(0, ...links.filter((l) => l.nav_group === draft.nav_group).map((l) => l.sort_order));
    try {
      const created = await createExternalLink({ company_id: companyId, ...draft, label, url: draft.url.trim(), sort_order: highest + 1 });
      state.setData((prev) => (prev ? [...prev, created] : [created]));
      setError("");
      return true;
    } catch (err) {
      setError(errorMessage(err));
      return false;
    }
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    setDialogError("");
    try {
      const id = removing.id;
      await deleteExternalLink(id);
      state.setData((prev) => (prev ? prev.filter((l) => l.id !== id) : prev));
      setOpenId((open) => (open === id ? null : open));
      setRemoving(null);
    } catch (err) {
      setDialogError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const groups = groupLinks(shown);

  const body = (
    <>
      {state.error && !state.data ? <Notice tone="error">{state.error}</Notice> : null}
      {!state.data && !state.error ? <SkeletonRows rows={3} /> : null}
      {error ? <Notice tone="error" className="mb-4">{error}</Notice> : null}
      {state.data ? (
        <>
          {groups.length === 0 ? (
            <p className={secondaryClass}>
              {onlyProvider ? `No ${LINK_PROVIDER_LABELS[onlyProvider]} links yet. Add the first one below, with a line on what it is for.` : "No links yet. Add the programs the team works in below, with a line on what each is for."}
            </p>
          ) : (
            <div className="space-y-5">
              {groups.map((g) => (
                <div key={g.group}>
                  <p className={eyebrowLabelClass}>{LINK_GROUP_LABELS[g.group]}</p>
                  <ul className="mt-1 divide-y divide-line">
                    {g.links.map((link) => (
                      <LinkRow
                        key={link.id}
                        link={link}
                        fixedProvider={onlyProvider !== undefined}
                        editing={openId === link.id}
                        onEdit={() => setOpenId(link.id)}
                        onSaved={(next) => state.setData((prev) => (prev ? prev.map((l) => (l.id === next.id ? next : l)) : prev))}
                        onError={setError}
                        onRemove={() => {
                          setDialogError("");
                          setRemoving(link);
                        }}
                        onDone={() => setOpenId(null)}
                      />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
          <AddLinkForm onAdd={add} onlyProvider={onlyProvider} />
        </>
      ) : null}
      {removing ? (
        <ConfirmDialog
          title="Remove this link?"
          body="People will no longer see it in the hub. The page it points to is not affected."
          confirmLabel="Remove"
          tone="danger"
          busy={busy}
          error={dialogError}
          onConfirm={() => void remove()}
          onCancel={() => setRemoving(null)}
        />
      ) : null}
    </>
  );

  if (onlyProvider) return <div>{body}</div>;
  return (
    <Section
      eyebrow="Admins add, everyone reads"
      title="Links to outside tools"
      description="Where the work lives: the programs the team works in, such as Monday boards. Links show here and on Home for whoever they are for; a category other than General also puts a link on that section's page. People still sign in to those tools themselves."
    >
      {body}
    </Section>
  );
}
