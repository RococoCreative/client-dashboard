// The views under a section's dashboard: one card for each outside page the company keeps beside
// it, such as a spreadsheet, a board or a report. A card says what the page is and where it lives;
// choosing it opens the page over the hub when its tool is one the hub may frame, and in its own
// tab when it is not. Nothing loads from outside until a card is opened, so a page of cards stays
// light however many there are.
//
// A view is a link the company keeps (external_links, 0031) in this section's category, so it is
// the same row Resources and Home list, and who reads it is decided by RLS on its audience, never
// here. The controls to add, change, order and remove show only to someone who manages links. An
// open view is named in the address (?view=), so it can be sent to someone; the id is only ever
// looked up among the links this company's read returned.
import { ArrowLeft, ArrowRight, ChartColumn, Database, ExternalLink as ExternalLinkIcon, Maximize2, Pencil, SquareKanban, Table2, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import Badge from "../ui/Badge.tsx";
import Button from "../ui/Button.tsx";
import ConfirmDialog from "../ui/ConfirmDialog.tsx";
import IconButton from "../ui/IconButton.tsx";
import Notice from "../ui/Notice.tsx";
import Section from "../ui/Section.tsx";
import SkeletonRows from "../ui/SkeletonRows.tsx";
import { itemTitleClass, metaClass, secondaryClass } from "../ui/type.ts";
import { useAsync } from "../../hooks/useAsync.ts";
import { errorMessage } from "../../lib/errors.ts";
import { LINK_GROUP_LABELS, byLinkOrder, embedOf } from "../../lib/links.ts";
import { createExternalLink, deleteExternalLink, listExternalLinks, updateExternalLink } from "../../services/externalLinks.ts";
import { LINK_AUDIENCE_LABELS, LINK_PROVIDER_LABELS, type ExternalLink, type LinkNavGroup, type LinkProvider } from "../../types/database.ts";
import ViewForm, { type ViewDraft } from "./ViewForm.tsx";
import ViewLightbox from "./ViewLightbox.tsx";

const PROVIDER_ICONS: Record<LinkProvider, LucideIcon> = {
  google_sheets: Table2,
  airtable: Database,
  monday: SquareKanban,
  looker_studio: ChartColumn,
  quickbooks: ChartColumn,
  other: ExternalLinkIcon,
};

const FACE = "flex flex-1 flex-col items-start gap-3 rounded-t-lg p-4 text-left transition-colors duration-150 hover:bg-surface-2";

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// What a card shows, whichever way it opens.
function Face({ link, opensHere }: { link: ExternalLink; opensHere: boolean }) {
  const Icon = PROVIDER_ICONS[link.provider];
  return (
    <>
      <span className="flex w-full items-start justify-between gap-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-line bg-surface-2 text-accent">
          <Icon size={18} aria-hidden />
        </span>
        <Badge tone="neutral">{LINK_PROVIDER_LABELS[link.provider]}</Badge>
      </span>
      <span className="min-w-0">
        <span className={`block [overflow-wrap:anywhere] ${itemTitleClass}`}>{link.label}</span>
        {link.destination_note ? <span className={`mt-0.5 block ${secondaryClass}`}>{link.destination_note}</span> : null}
      </span>
      <span className={`mt-auto flex items-center gap-1.5 ${metaClass}`}>
        {opensHere ? <Maximize2 size={12} aria-hidden /> : <ExternalLinkIcon size={12} aria-hidden />}
        {opensHere ? "Opens here" : `Opens in a new tab, ${hostOf(link.url)}`}
      </span>
    </>
  );
}

function ViewCard({
  link,
  canManage,
  busy,
  canMoveEarlier,
  canMoveLater,
  onOpen,
  onMove,
  onEdit,
  onDelete,
}: {
  link: ExternalLink;
  canManage: boolean;
  busy: boolean;
  canMoveEarlier: boolean;
  canMoveLater: boolean;
  onOpen: () => void;
  onMove: (by: -1 | 1) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const opensHere = embedOf(link) !== null;
  return (
    <li className="flex min-w-0 flex-col rounded-lg border border-line bg-surface transition-colors duration-150 hover:border-line-strong">
      {opensHere ? (
        <button type="button" onClick={onOpen} aria-label={`${link.label}, opens here`} className={FACE}>
          <Face link={link} opensHere />
        </button>
      ) : (
        <a href={link.url} target="_blank" rel="noopener noreferrer" aria-label={`${link.label}, opens in a new tab`} className={FACE}>
          <Face link={link} opensHere={false} />
        </a>
      )}
      {canManage ? (
        <div className="flex items-center justify-between gap-2 border-t border-line px-2 py-1">
          <div className="flex items-center">
            <IconButton label={`Move ${link.label} earlier`} disabled={!canMoveEarlier || busy} onClick={() => onMove(-1)}>
              <ArrowLeft size={15} aria-hidden />
            </IconButton>
            <IconButton label={`Move ${link.label} later`} disabled={!canMoveLater || busy} onClick={() => onMove(1)}>
              <ArrowRight size={15} aria-hidden />
            </IconButton>
            <IconButton label={`Edit ${link.label}`} disabled={busy} onClick={onEdit}>
              <Pencil size={15} aria-hidden />
            </IconButton>
            <span className={`ml-1 ${metaClass}`}>{LINK_AUDIENCE_LABELS[link.audience]}</span>
          </div>
          <Button variant="danger" size="sm" aria-label={`Delete ${link.label}`} disabled={busy} onClick={onDelete}>
            Delete
          </Button>
        </div>
      ) : null}
    </li>
  );
}

export default function ViewCards({ companyId, navGroup, canManage }: { companyId: string; navGroup: LinkNavGroup; canManage: boolean }) {
  const state = useAsync(() => listExternalLinks(companyId, { navGroup }), [companyId, navGroup]);
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState<{ link: ExternalLink | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [removing, setRemoving] = useState<ExternalLink | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const [ordering, setOrdering] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [announcement, setAnnouncement] = useState("");

  const list = [...(state.data ?? [])].sort(byLinkOrder);
  const openId = params.get("view");
  const open = openId ? list.find((l) => l.id === openId) : undefined;
  const openSrc = open ? embedOf(open) : null;

  function setOpen(id: string | null) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id) next.set("view", id);
        else next.delete("view");
        return next;
      },
      { replace: id === null },
    );
  }

  async function save(draft: ViewDraft) {
    const editing = form?.link ?? null;
    setSaving(true);
    setSaveError("");
    try {
      const saved = editing
        ? await updateExternalLink(editing.id, draft)
        : await createExternalLink({ company_id: companyId, nav_group: navGroup, ...draft, sort_order: Math.max(0, ...list.map((l) => l.sort_order)) + 1 });
      state.setData((prev) => (editing ? (prev ?? []).map((l) => (l.id === saved.id ? saved : l)) : [...(prev ?? []), saved]));
      setForm(null);
    } catch (err) {
      setSaveError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!removing) return;
    setRemoveBusy(true);
    setRemoveError("");
    try {
      await deleteExternalLink(removing.id);
      state.setData((prev) => (prev ?? []).filter((l) => l.id !== removing.id));
      setRemoving(null);
    } catch (err) {
      setRemoveError(errorMessage(err));
    } finally {
      setRemoveBusy(false);
    }
  }

  // Shows the new order at once, saves only the rows whose place changed, and puts the old order
  // back if a save fails.
  async function move(from: number, by: -1 | 1) {
    const to = from + by;
    if (to < 0 || to >= list.length) return;
    const order = [...list];
    order.splice(to, 0, ...order.splice(from, 1));
    const after = order.map((l, i) => ({ ...l, sort_order: i + 1 }));
    const moved = after.filter((l) => list.find((b) => b.id === l.id)?.sort_order !== l.sort_order);
    const before = state.data ?? [];
    state.setData(after);
    setOrderError("");
    setOrdering(true);
    setAnnouncement(`${list[from].label} moved to place ${to + 1} of ${list.length}.`);
    try {
      await Promise.all(moved.map((l) => updateExternalLink(l.id, { sort_order: l.sort_order })));
    } catch (err) {
      state.setData(before);
      setOrderError(errorMessage(err, "The new order could not be saved."));
    } finally {
      setOrdering(false);
    }
  }

  // Someone who cannot add a view sees nothing at all until there is one to see.
  if (!canManage && list.length === 0) return state.error ? <Notice tone="error">{state.error}</Notice> : null;

  const actions = canManage ? (
    <Button
      size="sm"
      variant="secondary"
      disabled={state.data === null}
      onClick={() => {
        setSaveError("");
        setForm({ link: null });
      }}
    >
      Add view
    </Button>
  ) : null;

  return (
    <Section
      eyebrow={LINK_GROUP_LABELS[navGroup]}
      title="Views"
      description="Spreadsheets, boards and reports kept in other tools. Choose one to open it here."
      actions={actions}
    >
      {state.error && !state.data ? <Notice tone="error">{state.error}</Notice> : null}
      {orderError ? <Notice tone="error" className="mb-4">{orderError}</Notice> : null}
      <p className="sr-only" role="status" aria-live="polite">{announcement}</p>

      {state.loading && state.data === null ? (
        <SkeletonRows rows={2} />
      ) : list.length === 0 && !state.error ? (
        <div className="rounded-md border border-dashed border-line-strong px-6 py-8 text-center">
          <p className="text-sm font-medium text-ink">No views yet</p>
          <p className={`mx-auto mt-1 max-w-md ${secondaryClass}`}>
            Add a view to keep a spreadsheet, a board or a report one step away. Google Sheets, Airtable, Looker Studio and shared Monday boards open here; anything else opens in its own tab.
          </p>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Views">
          {list.map((link, index) => (
            <ViewCard
              key={link.id}
              link={link}
              canManage={canManage}
              busy={ordering}
              canMoveEarlier={index > 0}
              canMoveLater={index < list.length - 1}
              onOpen={() => setOpen(link.id)}
              onMove={(by) => void move(index, by)}
              onEdit={() => {
                setSaveError("");
                setForm({ link });
              }}
              onDelete={() => {
                setRemoveError("");
                setRemoving(link);
              }}
            />
          ))}
        </ul>
      )}

      {open && openSrc ? <ViewLightbox link={open} src={openSrc} onClose={() => setOpen(null)} /> : null}
      {form ? <ViewForm link={form.link} saving={saving} error={saveError} onSave={(draft) => void save(draft)} onClose={() => setForm(null)} /> : null}
      {removing ? (
        <ConfirmDialog
          title={`Delete ${removing.label}?`}
          body="This removes the view from the hub, here and wherever else the link shows. The page it points to is not affected."
          confirmLabel="Delete"
          busy={removeBusy}
          error={removeError}
          onConfirm={() => void remove()}
          onCancel={() => setRemoving(null)}
        />
      ) : null}
    </Section>
  );
}
