import React from "react";
import type { SheetPlan } from "../../sheets/plan";
import { SheetReview } from "./SheetReview";
import type { ImportFlow } from "./useImport";

export const ReviewStep: React.FC<{ flow: ImportFlow; onChangeSheet: () => void; onDone: (plan: SheetPlan) => void }> = ({ flow, onChangeSheet, onDone }) => {
  const { loaded, reading, plan } = flow;
  if (!loaded || !reading || !plan) return null;
  return (
    <SheetReview reading={reading} plan={plan} isFile={loaded.source === "csv"} switches={loaded.draft.switches} corrections={loaded.draft.corrections} addLookalikes={loaded.draft.addLookalikes}
      busy={flow.busy} error={flow.error} onSwitch={(switches) => flow.change({ switches })} onCorrect={(corrections) => flow.change({ corrections })}
      currency={flow.currency} removeOlder={Boolean(loaded.draft.removeOlder)} removeUnused={Boolean(loaded.draft.removeUnused)} onRemoveUnused={(removeUnused) => flow.change({ removeUnused })} onKind={(key, kind) => flow.change({ kindChoices: { ...loaded.draft.kindChoices, [key]: kind } })} choicesChanged={flow.choicesChanged} onCurrency={(currency) => flow.change({ currency })} onRemoveOlder={(removeOlder) => flow.change({ removeOlder })} onBack={flow.close}
      onAddLookalikes={(addLookalikes) => flow.change({ addLookalikes })} onChangeSheet={onChangeSheet}
      onImport={() => void flow.save().then((done) => { if (done) onDone(done); })} />
  );
};
