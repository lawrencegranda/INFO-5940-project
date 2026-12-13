// "Remove from library" (follow-up plan Step 2). One quiet action in the Inbox
// details and in a saved file's Details panel. Pressing it asks in place, with
// "Keep" focused so Enter never removes by accident. Escape or "Keep" closes
// the question and puts focus back on the action. Nothing is removed until
// "Remove" is pressed. If the library is off, nothing is removed and the
// reason shows under the question.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { LibraryApi } from "../api.ts";

export type RemoveApi = Pick<LibraryApi, "removeDocument">;

// The question asked before removing. `copies` is how many saved copies go
// with the file; an older library that does not send it gets the short form.
export function removeQuestion(name: string, copies: number | undefined): string {
  if (copies === undefined || copies < 1) return `Remove “${name}”? This can't be undone.`;
  if (copies === 1) return `Remove “${name}” and its saved copy? This can't be undone.`;
  return `Remove “${name}” and its ${copies.toLocaleString("en-US")} saved copies? This can't be undone.`;
}

export function removedNote(name: string): string {
  return `Removed “${name}”.`;
}

type State =
  | { kind: "idle" }
  | { kind: "asking"; message?: string }
  | { kind: "removing" }
  | { kind: "problem"; message: string };

type Snapshot = {
  copies: number | undefined;
  revision: number | undefined;
  currentVersionId: string | null | undefined;
};

export function RemoveDocument(props: {
  api: RemoveApi;
  documentId: string;
  name: string;
  copies: number | undefined;
  revision?: number;
  currentVersionId?: string | null;
  onConflict?: () => void;
  // After the library removed the file (or it was already gone). The owner
  // leaves the page or reloads its list, and says so. `confirmedHash` is the
  // URL hash at the moment the student confirmed removal.
  onRemoved: (name: string, confirmedHash: string) => void;
  testIdPrefix: string;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [snapshot, setSnapshot] = useState<Snapshot>({
    copies: props.copies,
    revision: props.revision,
    currentVersionId: props.currentVersionId,
  });
  const trigger = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const backToTrigger = useRef(false);
  const questionId = useId();
  const open = state.kind !== "idle";

  useEffect(() => {
    setState({ kind: "idle" });
    setSnapshot({
      copies: props.copies,
      revision: props.revision,
      currentVersionId: props.currentVersionId,
    });
  }, [props.documentId]);

  useEffect(() => {
    if (!open) {
      setSnapshot({
        copies: props.copies,
        revision: props.revision,
        currentVersionId: props.currentVersionId,
      });
    }
  }, [open, props.copies, props.revision, props.currentVersionId]);

  useEffect(() => {
    if (state.kind === "asking") keep.current?.focus();
    if (state.kind === "idle" && backToTrigger.current) {
      backToTrigger.current = false;
      trigger.current?.focus();
    }
  }, [state.kind]);

  function openConfirmation() {
    setSnapshot({
      copies: props.copies,
      revision: props.revision,
      currentVersionId: props.currentVersionId,
    });
    setState({ kind: "asking" });
  }

  function cancel() {
    backToTrigger.current = true;
    setState({ kind: "idle" });
  }

  async function remove() {
    const confirmedHash = window.location.hash;
    setState({ kind: "removing" });
    const hasExtraExpectations =
      snapshot.revision !== undefined || snapshot.currentVersionId !== undefined;
    const result = hasExtraExpectations
      ? await props.api.removeDocument(props.documentId, snapshot.copies, {
          ...(snapshot.revision !== undefined ? { expectedRevision: snapshot.revision } : {}),
          ...(snapshot.currentVersionId !== undefined
            ? { expectedCurrentVersionId: snapshot.currentVersionId }
            : {}),
        })
      : await props.api.removeDocument(props.documentId, snapshot.copies);
    if (result.kind === "ok" || result.kind === "not-found") {
      props.onRemoved(props.name, confirmedHash);
      return;
    }
    if (result.kind === "conflict") {
      setSnapshot((current) => ({
        copies: result.copies ?? result.revision,
        revision: result.documentRevision ?? current.revision,
        currentVersionId:
          result.currentVersionId !== undefined
            ? result.currentVersionId
            : current.currentVersionId,
      }));
      props.onConflict?.();
      setState({
        kind: "asking",
        message: "A newer copy or edit arrived after you opened confirmation. Review the updated details and confirm again.",
      });
      return;
    }
    setState({
      kind: "problem",
      message:
        result.kind === "error"
          ? `Nothing was removed. ${result.message}`
          : "Nothing was removed. The library could not remove this file.",
    });
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" && state.kind !== "removing") {
      event.preventDefault();
      cancel();
    }
  }

  if (state.kind === "idle") {
    return (
      <div className="remove">
        <button
          ref={trigger}
          type="button"
          className="link-button remove-trigger"
          onClick={openConfirmation}
          data-testid={`${props.testIdPrefix}-remove-button`}
        >
          Remove from library
        </button>
      </div>
    );
  }

  const removing = state.kind === "removing";
  return (
    <div
      className="remove remove-ask"
      role="group"
      aria-labelledby={questionId}
      onKeyDown={onKey}
      data-testid={`${props.testIdPrefix}-remove-region`}
    >
      <p id={questionId} className="remove-question" data-testid={`${props.testIdPrefix}-remove-question-text`}>
        {removeQuestion(props.name, snapshot.copies)}
      </p>
      <div className="remove-actions">
        <button
          type="button"
          className="button button-danger"
          onClick={remove}
          disabled={removing}
          aria-busy={removing}
          data-testid={`${props.testIdPrefix}-remove-confirm-button`}
        >
          {removing ? "Removing…" : "Remove"}
        </button>
        <button
          ref={keep}
          type="button"
          className="button button-secondary"
          onClick={cancel}
          disabled={removing}
          data-testid={`${props.testIdPrefix}-remove-keep-button`}
        >
          Keep
        </button>
      </div>
      {(state.kind === "problem" || (state.kind === "asking" && state.message)) ? (
        <p className="remove-problem" role="alert" data-testid={`${props.testIdPrefix}-remove-problem-text`}>
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
