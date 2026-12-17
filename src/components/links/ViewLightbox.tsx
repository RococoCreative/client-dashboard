// One outside page opened over the hub: the view behind a card, shown as large as the screen
// allows, with its name, the way out to its own tab, and Close. The hub holds none of what the
// frame shows and signs nobody in to it: the tool's own sign-in or share setting decides what
// appears. The frame carries no referrer and is only ever given an address on a trusted host
// (lib/links.ts), which the caller has already checked.
import { ExternalLink as ExternalLinkIcon, X } from "lucide-react";
import IconButton from "../ui/IconButton.tsx";
import Modal from "../ui/Modal.tsx";
import { metaClass, secondaryClass } from "../ui/type.ts";
import { LINK_PROVIDER_LABELS, type ExternalLink } from "../../types/database.ts";

export default function ViewLightbox({ link, src, onClose }: { link: ExternalLink; src: string; onClose: () => void }) {
  return (
    <Modal onClose={onClose} labelledBy="view-lightbox-title" size="full">
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-6">
        <div className="min-w-0">
          <p className={metaClass}>{LINK_PROVIDER_LABELS[link.provider]}</p>
          <h2 id="view-lightbox-title" className="font-display text-lg text-heading [overflow-wrap:anywhere]">
            {link.label}
          </h2>
          {link.destination_note ? <p className={`mt-0.5 ${secondaryClass}`}>{link.destination_note}</p> : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <a
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${link.label}, opens in a new tab`}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[13px] text-link transition-colors duration-150 hover:underline tap:min-h-11"
          >
            Open in a new tab <ExternalLinkIcon size={14} aria-hidden />
          </a>
          <IconButton label="Close" onClick={onClose}>
            <X size={16} aria-hidden />
          </IconButton>
        </div>
      </div>
      {/* The page sits inside the same margin as the header, so its content never meets the edge. */}
      <div className="bg-surface px-4 py-4 sm:px-6">
        <iframe
          src={src}
          sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
          referrerPolicy="no-referrer"
          title={link.label}
          className="block h-[70vh] w-full bg-surface"
        />
      </div>
      <p className={`border-t border-line px-4 py-2 sm:px-6 ${metaClass}`}>
        If this stays blank, the page needs its own sign-in or does not allow being shown here. Open it in a new tab instead.
      </p>
    </Modal>
  );
}
