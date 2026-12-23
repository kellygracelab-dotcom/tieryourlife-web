import { useLayoutEffect, useMemo, useRef } from "react";
import { useSession } from "../../app/session";
import { findPictureBatch, findPictures } from "../../lib/api";
import { PictureRefused, uploadPicture } from "../../lib/pictures";
import { cardAdded } from "../../lib/usageEvents";
import { AddCardBox } from "../editor/AddCardBox";
import type { EditorTier } from "../editor/model";
import { namesOnList } from "../editor/useEnteredNames";
import type { FindPictures } from "../editor/usePictures";
import { TierDialog } from "../editor/TierDialog";
import { addEditorCard } from "./addEditorCard";
import { editTier, liveItems, pictureOf, rankedTiers, setPicture, type Board } from "./model";
import { applyTierAction, type RemovedTier } from "./tierEditing";
import { nextUid } from "./useBoards";

interface Props {
  edit: number | "add";
  inSheet?: boolean;
  board: Board;
  change: (edit: (current: Board) => Board) => boolean;
  onClose: () => void;
  finishPicture: (edit: (board: Board) => Board) => void;
  onRemoved: (removed: RemovedTier) => void;
}

/** Confirmed edits belong to the open Community visit. */
export function CommunityCopyEdit({
  edit,
  inSheet = false,
  board,
  change,
  onClose,
  onRemoved,
  finishPicture,
}: Props) {
  const { account, signIn } = useSession();
  const active = useRef(true);
  const picked = useRef(new Map<string, string>());
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  // The answers come in the order this list wants, its section's kind first,
  // as on a list of one's own: Enter takes the first (editor/enterFind).
  const section = board.category;
  const topic = board.topic?.id ?? null;
  const find = useMemo<FindPictures>(
    () => (ask, signal) =>
      findPictures(
        {
          ...ask,
          ...(section === null || section === "" ? {} : { section }),
          ...(topic === null || topic === "" ? {} : { topic }),
        },
        signal,
      ),
    [section, topic],
  );

  if (edit !== "add") {
    const opened = rankedTiers(board)[edit];
    if (!opened) return null;
    const tier: EditorTier = { ...opened, key: opened.uid };
    return (
      <TierDialog
        tier={tier}
        mode="edit"
        canRemove={rankedTiers(board).length > 1}
        onClose={onClose}
        dispatch={(action) => {
          if (action.type !== "removeTier") return;
          const result = applyTierAction(board, action, Date.now(), nextUid);
          if (result.removed && change((current) => (current === board ? result.board : current)))
            onRemoved(result.removed);
        }}
        onSave={(changed) => {
          change((current) => editTier(current, opened.uid, changed, Date.now()));
        }}
      />
    );
  }

  return (
    <AddCardBox
      inSheet={inSheet}
      {...(board.takenFrom === null ? {} : { board: namesOnList(board.takenFrom) })}
      items={liveItems(board).map((item) => ({
        key: item.uid,
        title: item.title,
        imageUrl: item.imageUrl,
        pictureId: item.pictureId,
      }))}
      category={board.category}
      find={find}
      findMany={findPictureBatch}
      upload={async (file) => {
        if (account?.kind !== "signedIn" && (await signIn()).kind !== "signedIn")
          throw new PictureRefused("signIn");
        if (!active.current) throw new PictureRefused("signIn");
        return uploadPicture(file);
      }}
      dispatch={(action) => {
        if (action.type !== "addItem") return;
        if (
          change((current) => {
            const added = addEditorCard(current, action, Date.now(), nextUid);
            if (action.key !== undefined) picked.current.set(action.key, added.cardUid);
            return added.board;
          })
        )
          cardAdded();
      }}
      onPictureKept={(key, shown, kept) => {
        const cardUid = picked.current.get(key);
        finishPicture((current) => {
          const card = current.items.find(
            (item) => item.uid === cardUid && item.deletedAt === null && item.imageUrl === shown,
          );
          return card
            ? setPicture(
                current,
                card.uid,
                { ...pictureOf(card), imageUrl: kept.previewUrl, pictureId: kept.pictureId },
                Date.now(),
              )
            : current;
        });
      }}
    />
  );
}
