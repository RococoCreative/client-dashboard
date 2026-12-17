// Magic-link sign-in with tenant detection. As the person types, the domain is looked up
// (anonymously) against company_domains: a known domain names the company and switches the
// whole screen to its theme before any email is sent; an unknown domain (a personal
// address) shows a company picker. The pick is a courtesy for theming and messaging only:
// the profile an invitation created decides where the person actually lands. Account
// creation is allowed here because the server-side signup gate is the real door.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import Button from "./ui/Button.tsx";
import Field from "./ui/Field.tsx";
import Notice from "./ui/Notice.tsx";
import CenteredCard from "./CenteredCard.tsx";
import { inputClass, selectClass } from "./ui/forms.ts";
import { tapTargetClass } from "./ui/tap.ts";
import { listPublicCompanies, lookupCompanyForEmail, sendMagicLink } from "../services/auth.ts";
import { friendlyAuthError } from "../lib/authErrors.ts";
import { emailDomain, isRococoEmail, isValidEmail, normalizeEmail } from "../lib/email.ts";
import { applyTheme } from "../lib/theme.ts";
import { storeLoginHint } from "../lib/loginHint.ts";
import type { PublicCompany } from "../types/database.ts";

type Phase = "idle" | "sending" | "sent" | "error";

export default function Login() {
  const params = new URLSearchParams(window.location.search);
  const [email, setEmail] = useState(params.get("email") ?? "");
  // The last domain lookup that landed, tagged with the domain it answered for.
  const [lookup, setLookup] = useState<{ domain: string; company: PublicCompany | null } | null>(null);
  const [companies, setCompanies] = useState<PublicCompany[] | null>(null);
  // Separate from the list itself: an empty list and a list that failed to load look the same
  // to the picker, but only one of them is worth telling the person about and retrying.
  const [companiesFailed, setCompaniesFailed] = useState(false);
  const [picked, setPicked] = useState(params.get("company") ?? "");
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState("");
  const lookupTick = useRef(0);

  const rococo = isRococoEmail(email);
  const domain = emailDomain(email);
  // The lookup only counts while it still matches what is typed; a Rococo address or an
  // address without a domain has no company to recognize.
  const current = domain && !rococo && lookup?.domain === domain ? lookup : null;
  const company = current?.company ?? null;
  const needsPick = current !== null && current.company === null;

  // Recognize the company from the domain as the person types, debounced so a lookup never
  // fires per keystroke. A stale response is dropped by the tick check.
  useEffect(() => {
    const target = emailDomain(email);
    if (!target || rococo) return;
    const tick = ++lookupTick.current;
    const timer = setTimeout(() => {
      lookupCompanyForEmail(email)
        .then((found) => {
          if (tick === lookupTick.current) setLookup({ domain: target, company: found });
        })
        .catch(() => {
          if (tick === lookupTick.current) setLookup({ domain: target, company: null });
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [email, rococo]);

  // The picker list loads once it is first needed. A failure leaves companies null so this
  // runs again on the next keystroke rather than stranding the person with an empty picker
  // they cannot get past.
  useEffect(() => {
    if (!needsPick || companies) return;
    let active = true;
    listPublicCompanies()
      .then((list) => {
        if (!active) return;
        setCompanies(list);
        setCompaniesFailed(false);
      })
      .catch(() => {
        if (active) setCompaniesFailed(true);
      });
    return () => {
      active = false;
    };
  }, [needsPick, companies]);

  const pickedCompany = needsPick ? (companies?.find((c) => c.slug === picked) ?? null) : null;
  const activeCompany = company ?? pickedCompany;

  // The screen wears the recognized company's colors the moment it knows them.
  useEffect(() => {
    applyTheme(activeCompany?.theme_key ?? "rococo");
  }, [activeCompany?.theme_key]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const address = normalizeEmail(email);
    if (phase === "sending") return;
    if (!isValidEmail(address)) {
      setPhase("error");
      setMessage("Enter your work email address.");
      return;
    }
    if (needsPick && !pickedCompany) {
      setPhase("error");
      setMessage("Pick your company so we can sign you in to the right hub.");
      return;
    }
    setPhase("sending");
    setMessage("");
    try {
      if (pickedCompany) storeLoginHint(pickedCompany.slug);
      await sendMagicLink(address);
      setPhase("sent");
    } catch (err) {
      setPhase("error");
      setMessage(friendlyAuthError(err));
    }
  }

  const heading = activeCompany ? activeCompany.name : rococo ? "Rococo Creative" : "Company Hub";

  return (
    <CenteredCard
      footer={
        <>
          <p className="eyebrow">Company Hub by Rococo Creative</p>
          {/* The sign-in screen is the hub's public homepage, where an outside provider's review looks for these. */}
          <p className="mt-2 text-xs text-ink-3">
            <a href="/legal/privacy.html" className={`text-ink-3 hover:text-ink-2 hover:underline ${tapTargetClass}`}>Privacy Policy</a>
            <span aria-hidden="true" className="mx-2">·</span>
            <a href="/legal/eula.html" className={`text-ink-3 hover:text-ink-2 hover:underline ${tapTargetClass}`}>Terms</a>
          </p>
        </>
      }
    >
      {activeCompany?.logo_url ? (
        <img src={activeCompany.logo_url} alt="" className="mb-4 h-8 w-auto max-w-[180px] object-contain object-left" />
      ) : null}
      <p className="eyebrow">{heading}</p>
      <h1 className="mt-3 font-display text-3xl tracking-display text-heading">Sign in</h1>
      <p className="mt-1.5 text-sm text-ink-2">
        Enter your work email and we will send a one-time sign-in link. No password to remember.
      </p>

      {phase === "sent" ? (
        <div className="mt-6">
          <Notice tone="success">
            Check <b>{normalizeEmail(email)}</b> for your sign-in link. Open it on this device to continue. You will
            stay signed in here.
          </Notice>
          <Button
            variant="link"
            size="sm"
            onClick={() => {
              setPhase("idle");
              setMessage("");
            }}
            className="mt-4"
          >
            Use a different email
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
          <Field label="Work email" htmlFor="login-email">
            <input
              id="login-email"
              type="email"
              required
              autoComplete="email"
              autoFocus
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (phase === "error") setPhase("idle");
              }}
              placeholder="you@company.com"
              className={inputClass}
            />
          </Field>

          {company ? (
            <p className="flex items-center gap-1.5 text-[13px] text-success" role="status">
              <Check size={14} aria-hidden /> Signing in to {company.name}
            </p>
          ) : null}

          {needsPick ? (
            <Field
              label="Your company"
              htmlFor="login-company"
              hint={
                companiesFailed
                  ? "We could not load the company list. Check your connection and try again."
                  : "We did not recognize that email domain. Choose the company you work with."
              }
            >
              <select
                id="login-company"
                value={picked}
                onChange={(e) => {
                  setPicked(e.target.value);
                  if (phase === "error") setPhase("idle");
                }}
                className={selectClass}
              >
                <option value="">Choose a company</option>
                {(companies ?? []).map((c) => (
                  <option key={c.id} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          {phase === "error" ? <Notice tone="error">{message}</Notice> : null}

          <Button type="submit" disabled={phase === "sending"} className="w-full">
            {phase === "sending" ? "Sending link..." : "Send sign-in link"}
          </Button>
        </form>
      )}
    </CenteredCard>
  );
}
