import { useEffect, useState } from "react";
import { errorOf } from "../../api/errors";
import { strings } from "../../strings";
import { ConfirmDialog } from "../../ui/ConfirmDialog";
import { type AcceptShown, setRulesAsker } from "../../lib/rulesGate";
import "./rules.css";

interface Asking {
  accept: AcceptShown;
  answer: (accepted: boolean) => void;
}

/** The rules, numbered, as the contract words them in the page's language. */
export function RulesText() {
  const all = [
    strings.rules.rule1,
    strings.rules.rule2,
    strings.rules.rule3,
    strings.rules.rule4,
    strings.rules.rule5,
    strings.rules.rule6,
    strings.rules.rule7,
  ];
  return (
    <>
      <p>{strings.rules.intro}</p>
      <ol className="rules__list">
        {all.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ol>
    </>
  );
}

/**
 * Where the rules for public content are asked (audit WB10): mounted once
 * with the page, it answers the gate before a public contribution goes.
 */
export function RulesHost() {
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setRulesAsker(
      (_rules, accept) =>
        new Promise<boolean>((resolve) => {
          setFailed(false);
          setAsking({
            accept,
            answer: (accepted) => {
              setAsking(null);
              resolve(accepted);
            },
          });
        }),
    );
    return () => setRulesAsker(null);
  }, []);
  if (asking === null) return null;
  const confirm = () => {
    setBusy(true);
    setFailed(false);
    asking.accept().then(
      () => {
        setBusy(false);
        asking.answer(true);
      },
      (reason: unknown) => {
        setBusy(false);
        // A newer version in force is shown again, as it is, and accepted with the next press.
        if (errorOf(reason).kind !== "rulesChanged") setFailed(true);
      },
    );
  };
  return (
    <ConfirmDialog
      title={strings.rules.title}
      body={<RulesText />}
      confirmLabel={strings.rules.accept}
      busyLabel={strings.rules.accepting}
      cancelLabel={strings.rules.notNow}
      busy={busy}
      trouble={
        failed ? (
          <p className="rules__failed" role="alert">
            {strings.rules.failed}
          </p>
        ) : undefined
      }
      onConfirm={confirm}
      onCancel={() => asking.answer(false)}
    />
  );
}
