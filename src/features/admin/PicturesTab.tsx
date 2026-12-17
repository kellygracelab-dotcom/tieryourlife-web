import { useEffect, useState } from "react";
import type { SectionChanges, TopicChanges } from "../../api/admin";
import type { PictureLook } from "../../api/communityAdmin";
import type { SectionStats, Topic } from "../../api/sections";
import {
  checkPictures,
  editSection,
  editTopic,
  findPictures,
  loadAdminSections,
  loadAllTopics,
} from "../../lib/api";
import { cropSectionOnCanvas, uploadPicture } from "../../lib/pictures";
import { fill, plural, strings } from "../../strings";
import { Button } from "../../ui/Button";
import { FocusedPicture } from "../../ui/FocusedPicture";
import type { SnackbarNotice } from "../../ui/Snackbar";
import {
  pictureFocusOf,
  sectionOf,
  servedPicture,
  topicNameOf,
  topicPicture,
  type Section,
} from "../sections/model";
import { PaneLoading } from "./PaneLoading";
import {
  PictureDialog,
  SECTION_PLACES,
  TOPIC_PLACES,
  type PictureDialogDeps,
  type PictureSave,
} from "./PictureDialog";

const words = () => strings.admin.community;

export interface PicturesDeps extends PictureDialogDeps {
  sections: () => Promise<{ sections: SectionStats[] }>;
  topics: (section: string) => Promise<{ topics: Topic[] }>;
  check: (urls: readonly string[]) => Promise<Map<string, PictureLook | null>>;
  upload: (bytes: Blob) => Promise<{ pictureId: string }>;
  editSection: (id: string, changes: SectionChanges) => Promise<SectionStats>;
  editTopic: (id: string, changes: TopicChanges) => Promise<Topic>;
}

export const picturesDeps: PicturesDeps = {
  sections: loadAdminSections,
  topics: loadAllTopics,
  check: checkPictures,
  upload: (bytes) => uploadPicture(bytes, async (made) => made),
  editSection,
  editTopic,
  crop: cropSectionOnCanvas,
  find: async (q) => (await findPictures({ q, scope: "all", page: 1, web: false })).items,
};

/** What the tile says under it: ok, or dim, check (dark, or narrower than 1200 px). */
function Look({ look }: { look: PictureLook | null | undefined }) {
  if (look === undefined || look === null) return <span className="community-look" />;
  return look.ok ? (
    <span className="community-look">{words().lookOk}</span>
  ) : (
    <span className="community-look community-look--check">{words().lookDim}</span>
  );
}

type Editing =
  { kind: "section"; section: Section } | { kind: "topic"; topic: Topic; section: Section };

/**
 * Pictures (BRIEF v2, section 3; after-2a): every section's tile with Change,
 * then the topics of the chosen section, the ones without a picture of their
 * own drawn dashed. Under each picture whether it looks right; the window
 * moves its focus or takes another picture. Section pictures are the owner's.
 */
export function PicturesTab({
  owner,
  notify,
  deps,
}: {
  owner: boolean;
  notify: (notice: SnackbarNotice) => void;
  deps: PicturesDeps;
}) {
  const [round, setRound] = useState(0);
  const [sections, setSections] = useState<
    { status: "loading" } | { status: "failed" } | { status: "ready"; list: Section[] }
  >({ status: "loading" });
  const [chosen, setChosen] = useState<string | null>(null);
  // The topics that came, with the section they are of: another section's show as loading.
  const [came, setCame] = useState<{ section: string; topics: Topic[] } | null>(null);
  const topics = came !== null && came.section === chosen ? came.topics : null;
  const [looks, setLooks] = useState<ReadonlyMap<string, PictureLook | null>>(new Map());
  const [editing, setEditing] = useState<Editing | null>(null);

  useEffect(() => {
    let current = true;
    deps.sections().then(
      (answer) => {
        if (!current) return;
        const list = answer.sections
          .filter((one) => (one.status ?? "approved") === "approved")
          .map((one) => sectionOf(one));
        setSections({ status: "ready", list });
        setChosen((before) => before ?? list[0]?.id ?? null);
      },
      () => current && setSections({ status: "failed" }),
    );
    return () => {
      current = false;
    };
  }, [deps, round]);

  useEffect(() => {
    if (chosen === null) return;
    let current = true;
    deps.topics(chosen).then(
      (answer) =>
        current &&
        setCame({
          section: chosen,
          topics: answer.topics.filter((topic) => topic.status === "approved"),
        }),
      () => current && setCame({ section: chosen, topics: [] }),
    );
    return () => {
      current = false;
    };
  }, [deps, chosen, round]);

  // Each picture is looked at once, when it first shows: dark, or narrower than 1200 px.
  const pictures = [
    ...(sections.status === "ready" ? sections.list.map((one) => one.picture) : []),
    ...(topics ?? []).map((topic) => topicPicture(topic)),
  ].filter((url): url is string => url !== null && !looks.has(url));
  const asking = pictures.join("\n");
  useEffect(() => {
    if (asking === "") return;
    let current = true;
    deps.check(asking.split("\n")).then(
      (found) => current && setLooks((before) => new Map([...before, ...found])),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [deps, asking]);

  if (sections.status === "loading") return <PaneLoading />;
  if (sections.status === "failed") {
    return (
      <div className="admin__trouble" role="alert">
        <p>{words().loadFailed}</p>
        <Button variant="tonal" icon="refresh" onClick={() => setRound((n) => n + 1)}>
          {strings.feed.tryAgain}
        </Button>
      </div>
    );
  }

  const section = sections.list.find((one) => one.id === chosen) ?? null;
  const missing = (topics ?? []).filter((topic) => topicPicture(topic) === null).length;

  const save = async (target: Editing, done: PictureSave) => {
    const pictureId = done.bytes === null ? null : (await deps.upload(done.bytes)).pictureId;
    if (target.kind === "section") {
      await deps.editSection(target.section.id, {
        ...(pictureId === null ? {} : { pictureId }),
        pictureFocus: done.focus,
      });
    } else {
      await deps.editTopic(target.topic.id, {
        ...(pictureId === null ? {} : { pictureId }),
        ...(pictureId !== null && done.link !== null
          ? { pictureAttribution: { link: done.link } }
          : {}),
        pictureFocus: done.focus,
      });
    }
    setEditing(null);
    notify({ text: words().pictureSaved });
    setRound((n) => n + 1);
  };

  return (
    <div className="community-pictures">
      <section className="community-pictures__part" aria-labelledby="community-sections">
        <header className="community-pictures__head">
          <h3 id="community-sections" className="community-block__title">
            {words().sections}
          </h3>
          <span className="community-block__note">
            {owner ? words().sectionsNote : words().sectionsOwnerOnly}
          </span>
        </header>
        <ul className="community-pictures__grid">
          {sections.list.map((one) => (
            <li key={one.id} className="community-pictures__item">
              <span className="community-tile community-pictures__tile">
                {one.picture !== null && (
                  <FocusedPicture
                    className="community-tile__picture"
                    src={servedPicture(one.picture, 480)}
                    focus={one.pictureFocus}
                    loading="lazy"
                  />
                )}
                <span className="community-tile__name">{one.name}</span>
              </span>
              <span className="community-pictures__under">
                <Look look={one.picture === null ? null : looks.get(one.picture)} />
                {owner && (
                  <button
                    type="button"
                    className="community-pictures__change"
                    aria-label={`${words().change} ${one.name}`}
                    onClick={() => setEditing({ kind: "section", section: one })}
                  >
                    {words().change}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="community-pictures__part" aria-labelledby="community-topics">
        <header className="community-pictures__head">
          <h3 id="community-topics" className="community-block__title">
            {words().topics}
          </h3>
          <div
            className="community-seg community-seg--scroll"
            role="group"
            aria-label={words().topicsOf}
          >
            {sections.list.map((one) => (
              <button
                key={one.id}
                type="button"
                className="community-seg__option"
                aria-pressed={one.id === chosen}
                onClick={() => setChosen(one.id)}
              >
                {one.name}
              </button>
            ))}
          </div>
          {topics !== null && topics.length > 0 && (
            <span className="community-block__note community-pictures__count">
              {fill(plural(words().topicsCount, topics.length), { missing })}
            </span>
          )}
        </header>
        {topics === null ? (
          <PaneLoading />
        ) : topics.length === 0 ? (
          <p className="community-block__empty">{words().noTopics}</p>
        ) : (
          <ul className="community-pictures__grid community-pictures__grid--topics">
            {topics.map((topic) => {
              const picture = topicPicture(topic);
              const name = topicNameOf(topic);
              return (
                <li key={topic.id} className="community-pictures__item">
                  <button
                    type="button"
                    className={
                      picture === null
                        ? "community-tile community-pictures__topic community-pictures__topic--none"
                        : "community-tile community-pictures__topic"
                    }
                    aria-label={`${words().change} ${name}`}
                    onClick={() =>
                      section !== null && setEditing({ kind: "topic", topic, section })
                    }
                  >
                    {picture !== null && (
                      <FocusedPicture
                        className="community-tile__picture"
                        src={servedPicture(picture, 480)}
                        focus={pictureFocusOf(topic)}
                        loading="lazy"
                      />
                    )}
                    <span className="community-tile__name">
                      {picture === null ? `${name} · ${words().noPicture}` : name}
                    </span>
                  </button>
                  {picture !== null && (
                    <span className="community-pictures__under">
                      <Look look={looks.get(picture)} />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {editing !== null && (
        <PictureDialog
          name={editing.kind === "section" ? editing.section.name : topicNameOf(editing.topic)}
          url={editing.kind === "section" ? editing.section.picture : topicPicture(editing.topic)}
          focus={
            editing.kind === "section"
              ? editing.section.pictureFocus
              : pictureFocusOf(editing.topic)
          }
          places={editing.kind === "section" ? SECTION_PLACES : TOPIC_PLACES}
          deps={deps}
          onSave={(done) => save(editing, done)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
