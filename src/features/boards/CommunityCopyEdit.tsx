import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Navigate, useNavigate } from "react-router";
import type { PublishedList, PublishedTier } from "../../api/types";
import { useSession } from "../../app/session";
import { findPictureBatch, noteTake } from "../../lib/api";
import { PictureRefused, uploadPicture } from "../../lib/pictures";
import { boardMade, cardAdded } from "../../lib/usageEvents";
import { strings } from "../../strings";
import { useModal } from "../../ui/useModal";
import { AddCardBox } from "../editor/AddCardBox";
import type { EditorTier } from "../editor/model";
import { TierDialog } from "../editor/TierDialog";
import type { Rows } from "../tierboard/model";
import { addEditorCard } from "./addEditorCard";
import { copyOfList } from "./listCopies";
import { editTier, liveItems, pictureOf, rankedTiers, setPicture, type Board } from "./model";
import { owners } from "./owners";
import { boardFromList } from "./publish";
import type { BoardsRepository } from "./repository";
import { noteRankingEdit } from "./sourceRanking";
import { applyTierAction, type TierChange } from "./tierEditing";
import { nextUid } from "./useBoards";

interface Props {
  edit: number | "add";
  list: PublishedList;
  rows: Rows | null;
  poolOrder?: readonly number[];
  ranked: boolean;
  repository?: BoardsRepository;
  onClose: () => void;
  onFailure: () => void;
}

/** An index alone can name a different tier after a removal or reorder on the copy. */
function sourceTierIn(board: Board, index: number, source: PublishedTier) {
  const tiers = rankedTiers(board);
  const matches = tiers.filter(
    (tier) => tier.label === source.label && tier.caption === source.caption,
  );
  if (matches.length === 1) return matches[0];
  const at = tiers[index];
  return at &&
    matches.includes(at) &&
    at.colorLight === source.colorLight &&
    at.colorDark === source.colorDark
    ? at
    : undefined;
}

/** The public ranking stays on screen until a confirmed edit has actually been saved. */
export function CommunityCopyEdit({
  edit,
  list,
  rows,
  poolOrder,
  ranked,
  repository,
  onClose,
  onFailure,
}: Props) {
  const navigate = useNavigate();
  const { account, signIn } = useSession();
  const repo = repository ?? owners.of(account?.kind === "signedIn" ? account.uid : null);
  const [existingAtOpen] = useState(() => copyOfList(repo.all(), list.id));
  const [opening] = useState(
    () => existingAtOpen ?? boardFromList(list, rows, Date.now(), nextUid, poolOrder),
  );
  const committed = useRef<string | null>(null);
  const active = useRef(true);
  const picked = useRef(new Map<string, string>());
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  // A sync or another tab can bring the copy in while the dialog is open.
  // Later cards of the same batch always go into the board the first card opened.
  function save(change: (current: Board) => TierChange) {
    if (!active.current && committed.current === null) return false;
    const knownUid = committed.current ?? existingAtOpen?.uid;
    const existing = knownUid === undefined ? copyOfList(repo.all(), list.id) : repo.get(knownUid);
    if (knownUid !== undefined && (existing === null || existing.deletedAt !== null)) return false;
    const before = existing ?? opening;
    const { board: next, removed } = change(before);
    if (next === before) return false;
    if (!repo.save(next)) {
      if (active.current) onFailure();
      return false;
    }
    if (existing === null) {
      void noteTake(list.id);
      boardMade(true);
      if (ranked) noteRankingEdit(next.uid);
    }
    if (committed.current === null) {
      committed.current = next.uid;
      void navigate(`/b/${encodeURIComponent(next.uid)}`, { state: removed ? { removed } : null });
    }
    return true;
  }

  if (edit !== "add") {
    const source = list.tiers[edit];
    const opened = source === undefined ? undefined : sourceTierIn(opening, edit, source);
    // The personal copy may have fewer tiers than its source after a removal.
    if (source === undefined || opened === undefined)
      return existingAtOpen === null ? null : (
        <Navigate to={`/b/${encodeURIComponent(existingAtOpen.uid)}`} />
      );
    const tier: EditorTier = { ...opened, key: opened.uid };
    const targetOf = (current: Board) =>
      current.uid === opening.uid
        ? current.tiers.find((one) => one.uid === opened.uid)
        : sourceTierIn(current, edit, source);
    return (
      <TierDialog
        tier={tier}
        mode="edit"
        canRemove={rankedTiers(opening).length > 1}
        onClose={onClose}
        dispatch={(action) => {
          if (action.type !== "removeTier") return;
          save((current) => {
            const target = targetOf(current);
            return target === undefined
              ? { board: current }
              : applyTierAction(
                  current,
                  { type: "removeTier", key: target.uid },
                  Date.now(),
                  nextUid,
                );
          });
        }}
        onSave={(changed) => {
          const changes: Partial<PublishedTier> = {};
          if (changed.label !== tier.label.trim()) changes.label = changed.label;
          if ((changed.caption ?? "") !== (tier.caption ?? "").trim())
            changes.caption = changed.caption;
          if (changed.colorLight !== tier.colorLight) changes.colorLight = changed.colorLight;
          if (changed.colorDark !== tier.colorDark) changes.colorDark = changed.colorDark;
          if (Object.keys(changes).length === 0) return;
          save((current) => {
            const target = targetOf(current);
            return {
              board: target
                ? editTier(current, target.uid, { ...target, ...changes }, Date.now())
                : current,
            };
          });
        }}
      />
    );
  }

  return (
    <AddDialog onClose={onClose}>
      <AddCardBox
        communityDialog
        items={liveItems(opening).map((item) => ({
          key: item.uid,
          title: item.title,
          imageUrl: item.imageUrl,
          pictureId: item.pictureId,
        }))}
        category={opening.category}
        findMany={findPictureBatch}
        upload={async (file) => {
          if (account?.kind !== "signedIn" && (await signIn()).kind !== "signedIn")
            throw new PictureRefused("signIn");
          if (!active.current && committed.current === null) throw new PictureRefused("signIn");
          return uploadPicture(file);
        }}
        dispatch={(action) => {
          if (action.type !== "addItem") return;
          if (
            save((current) => {
              const added = addEditorCard(current, action, Date.now(), nextUid);
              if (action.key !== undefined) picked.current.set(action.key, added.cardUid);
              return added;
            })
          )
            cardAdded();
        }}
        onPictureKept={(key, shown, kept) => {
          const current = committed.current === null ? null : repo.get(committed.current);
          const cardUid = picked.current.get(key);
          const card = current?.items.find(
            (item) => item.uid === cardUid && item.deletedAt === null && item.imageUrl === shown,
          );
          if (current && current.deletedAt === null && card)
            repo.save(
              setPicture(
                current,
                card.uid,
                { ...pictureOf(card), imageUrl: kept.previewUrl, pictureId: kept.pictureId },
                Date.now(),
              ),
            );
        }}
      />
    </AddDialog>
  );
}

function AddDialog({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useModal(box, onClose, "input[type=text]");
  return createPortal(
    <div className="scrim" onClick={onClose}>
      <div
        className="dialog community-add"
        role="dialog"
        aria-modal="true"
        aria-label={strings.new.sheetTitle}
        ref={box}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="dialog__title">{strings.new.sheetTitle}</h2>
        {children}
        <div className="dialog__actions">
          <button type="button" className="btn btn--text" onClick={onClose}>
            {strings.rank.cancel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
