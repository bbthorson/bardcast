import { buttons, Logo, QuestionSheet, Sheet, shell, WoodsBackdrop } from "@bardcast/app-kit";
import { font, on, shadow } from "@bardcast/brand";
import { askedByDm, campaignPath, waitingAcross } from "@bardcast/domain";
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { loadTables, sendAnswer, whoAmI, type Table } from "./api.js";

type Loaded = { is: "loading" } | { is: "failed" } | { is: "signed-out" } | { is: "in"; did: string; tables: Table[]; missed: boolean };

/**
 * The player surface: what's waiting for you, one question at a time, answered
 * out loud. Every word of a question comes from the campaign it was asked in. A
 * link can say which to start with, the same way a campaign's page does:
 * `?campaign=…&question=…`.
 */
export function App() {
  const link = useMemo(() => {
    const query = new URLSearchParams(window.location.search);
    return { campaign: query.get("campaign"), question: query.get("question") };
  }, []);
  const [state, setState] = useState<Loaded>({ is: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  /** The campaign of the answer that just went, until they move on. */
  const [justSent, setJustSent] = useState<Table | null>(null);

  useEffect(() => {
    let cancelled = false;
    load().then(
      (next) => !cancelled && setState(next),
      () => !cancelled && setState({ is: "failed" }),
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ is: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  if (state.is === "loading") return <Page title="One moment." />;
  if (state.is === "failed") {
    return (
      <Page title="We couldn't load your questions.">
        <Sheet>
          <p style={plain}>Check your connection and try again.</p>
          <button style={{ ...buttons.candle, alignSelf: "flex-start" }} onClick={retry}>
            Try again
          </button>
        </Sheet>
      </Page>
    );
  }
  if (state.is === "signed-out") {
    return (
      <Page title="Your DM has questions.">
        <Sheet>
          <p style={plain}>Sign in to see what's waiting for you.</p>
          <Go href="/">Sign in</Go>
        </Sheet>
      </Page>
    );
  }

  const { did, tables, missed } = state;
  const waiting = waitingAcross(tables, did, sent, link);
  const next = waiting[0];

  if (justSent) {
    return (
      <Page eyebrow={justSent.title} title="Your DM has it.">
        <Sheet>
          <p role="status" style={plain}>
            {next ? (waiting.length === 1 ? "There's one more question for you." : `There are ${waiting.length} more questions for you.`) : "That's everything for now."}
          </p>
          {next ? (
            <button style={{ ...buttons.candle, alignSelf: "flex-start" }} onClick={() => setJustSent(null)}>
              Next question
            </button>
          ) : (
            <Go href={campaignPath(justSent.id)}>See the campaign</Go>
          )}
        </Sheet>
      </Page>
    );
  }

  if (next) {
    const { table, prompt } = next;
    return (
      <Page eyebrow={table.title} title={`${table.character.name}, you're up.`}>
        <QuestionSheet
          key={prompt.antiphonyPromptUri}
          asked={askedByDm(prompt)}
          answer={{
            withNote: true,
            onSend: async (answer) => {
              await sendAnswer(did, table, prompt, answer);
              setSent((had) => new Set(had).add(prompt.antiphonyPromptUri!));
              setJustSent(table);
            },
          }}
        />
        {waiting.length > 1 && <p style={{ ...plain, marginTop: 16 }}>{waiting.length === 2 ? "One more after this." : `${waiting.length - 1} more after this.`}</p>}
      </Page>
    );
  }

  return (
    <Page title={missed ? "Some of your campaigns didn't load." : tables.length === 0 ? "You're not in a campaign yet." : "Nothing's waiting for you."}>
      <Sheet>
        <p style={plain}>
          {missed
            ? "There may be a question in one of them. Try again."
            : tables.length === 0
              ? "When a DM sends you an invite, open it and bring a character. Their questions show up here."
              : "You've answered everything so far. Your DM takes it from here."}
        </p>
        {missed ? (
          <button style={{ ...buttons.candle, alignSelf: "flex-start" }} onClick={retry}>
            Try again
          </button>
        ) : (
          <Go href="/">Go to Bardcast</Go>
        )}
      </Sheet>
    </Page>
  );
}

async function load(): Promise<Loaded> {
  const did = await whoAmI();
  if (!did) return { is: "signed-out" };
  return { is: "in", did, ...(await loadTables(did)) };
}

const plain: CSSProperties = { color: on.dim, fontSize: 15, lineHeight: 1.45, margin: 0 };

function Page({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <main style={shell}>
      <WoodsBackdrop />
      <div style={{ width: "100%", maxWidth: 520, margin: "0 auto", padding: "12px 24px 48px", boxSizing: "border-box", textShadow: shadow.text }}>
        <a href="/" aria-label="Bardcast home" style={{ display: "inline-flex", minHeight: 44, alignItems: "center", textDecoration: "none" }}>
          <Logo />
        </a>
        {eyebrow && <p style={{ fontFamily: font.mono, fontSize: 12, letterSpacing: "0.1em", textTransform: "uppercase", color: on.dim, margin: "28px 0 0" }}>{eyebrow}</p>}
        <h1 style={{ fontFamily: font.display, fontWeight: 400, fontSize: 36, lineHeight: 1.08, margin: eyebrow ? "8px 0 24px" : "28px 0 24px", textWrap: "pretty" }}>{title}</h1>
        {children}
      </div>
    </main>
  );
}

function Go({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} style={{ ...buttons.candle, alignSelf: "flex-start", textDecoration: "none" }}>
      {children}
    </a>
  );
}
