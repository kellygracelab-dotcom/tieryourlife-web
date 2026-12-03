import { useEffect, useState } from "react";
import { errorOf } from "../../api/errors";
import { strings } from "../../strings";
import { ConfirmDialog } from "../../ui/ConfirmDialog";
import { Icon } from "../../ui/Icon";
import { type AcceptShown, setRulesAsker } from "../../lib/rulesGate";
import "./rules.css";

interface Asking {
  accept: AcceptShown;
  answer: (accepted: boolean) => void;
}

/**
 * The rules as the contract words them, in the page's language (designer's
 * variant A, 03.12): the first, that it is public under one's name, on a
 * tinted card; the others with an icon each, the four "No …" closer together.
 * The words are the rules version's; only their look is the site's.
 */
export function RulesText() {
  const no = [strings.rules.rule3, strings.rules.rule4, strings.rules.rule5, strings.rules.rule6];
  return (
    <>
      <p className="rules__intro">{strings.rules.intro}</p>
      <ul className="rules__list">
        <li className="rules__rule rules__rule--lead">
          <Icon name="public" className="rules__icon" />
          <span>{strings.rules.rule1}</span>
        </li>
        <li className="rules__rule">
          <Icon name="image" className="rules__icon" />
          <span>{strings.rules.rule2}</span>
        </li>
        {no.map((rule) => (
          <li key={rule} className="rules__rule rules__rule--no">
            <Icon name="block" className="rules__icon" />
            <span>{rule}</span>
          </li>
        ))}
        <li className="rules__rule">
          <Icon name="flag" className="rules__icon" />
          <span>{strings.rules.rule7}</span>
        </li>
      </ul>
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
      tone="plain"
      scrolls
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
