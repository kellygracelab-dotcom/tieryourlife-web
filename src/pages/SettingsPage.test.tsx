import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { ListSummary } from "../api/types";
import { SessionContext, ShowFaceContext, type Session } from "../app/session";
import { ApiFailure } from "../api/errors";
import { faceChoicesOf } from "../features/account/faces";
import { SAVED_NOTE_MS } from "../features/account/useSaving";
import { BoardSyncContext, NOBODY, type BoardSyncControls } from "../features/boards/boardSync";
import { type CutFace, PictureRefused, type UploadedPicture } from "../lib/pictures";
import { HIDDEN_KEY } from "../features/community/hidden";
import { useHiddenStoreForTests } from "../features/community/useHidden";
import { memoryStore } from "../lib/storage";
import { playUrl } from "../lib/links";
import { THEME_KEY } from "../lib/theme";
import { USAGE_OFF_KEY } from "../lib/usageSwitch";
import { useCardFaceStoreForTests } from "../lib/cardFace";
import {
  SettingsPage,
  type Erase,
  type Face,
  type LoadLists,
  type LoadPhoto,
  type RemovePhoto,
  type RestorePhoto,
  type RefreshAuthor,
  type Rename,
  type MakeFace,
  type ShareSite,
  type UploadFace,
} from "./SettingsPage";
import { sayOnTheSite, siteNotice } from "../ui/siteNotice";
import { captureAccountAction } from "../lib/accountAction";
import { actionUser, deferred } from "../test/actionAccount";
import { tipsOff, tipWanted, useTipsStoreForTests } from "../ui/tipMemory";

vi.mock("../lib/api", () => ({
  followState: vi.fn(() => new Promise(() => undefined)),
  followAuthor: vi.fn(),
  unfollowAuthor: vi.fn(),
  suggestedAuthors: vi.fn(() => new Promise(() => undefined)),
  loadReports: vi.fn(() => new Promise(() => undefined)),
  report: vi.fn(),
  reportSubject: vi.fn(),
  loadMyLists: vi.fn(),
  refreshPublishedAuthor: vi.fn(),
  eraseMyAccount: vi.fn(),
}));
vi.mock("../lib/profile", async (original) => ({
  ...(await original<typeof import("../lib/profile")>()),
  renameAccount: vi.fn(),
  setFace: vi.fn(),
}));

const member: Session["account"] = {
  kind: "signedIn",
  uid: "u1",
  displayName: "Danylo",
  photoUrl: null,
};

const published = (title: string, previewImages: string[]): ListSummary => ({
  id: title,
  title,
  authorUid: "u1",
  authorName: "Danylo",
  authorPhotoUrl: null,
  category: "film_tv",
  itemCount: 3,
  coverImageUrl: null,
  previewImages,
  tierColors: [],
  updatedAt: 0,
  takeCount: 0,
});

const load = vi.fn<LoadLists>();
const rename = vi.fn<Rename>();
const face = vi.fn<Face>();
const refreshAuthor = vi.fn<RefreshAuthor>();
const erase = vi.fn<Erase>();
// Firebase's sign-in as the page reads it at a press: changed before React hears of it.
const firebaseAuth: { currentUser: ReturnType<typeof actionUser> | null } = {
  currentUser: actionUser("u1"),
};
const captureAction = (uid: string) => captureAccountAction(uid, firebaseAuth);
const upload = vi.fn<UploadFace>();
const makeFace = vi.fn<MakeFace>();
const loadPhoto = vi.fn<LoadPhoto>();
const removePhoto = vi.fn<RemovePhoto>();
const restorePhoto = vi.fn<RestorePhoto>();
const reread = vi.fn(async () => undefined);
const cut = vi.fn<CutFace>();
const showFace = vi.fn<(photoUrl: string | null | undefined) => void>();
const CUT = new Blob(["face"], { type: "image/jpeg" });
const SHOWN = "data:image/jpeg;base64,RkFDRQ==";

function FrontPage() {
  return <h1>Front page</h1>;
}

const open = (
  account: Session["account"] = member,
  sync?: BoardSyncControls,
  share?: ShareSite,
) => {
  const session: Session = {
    account,
    signIn: vi.fn(async () => ({ kind: "signedIn" as const, switched: false })),
    signOut: vi.fn(async () => undefined),
    refresh: vi.fn(),
  };
  const routes: RouteObject[] = [
    {
      path: "/settings",
      element: (
        <SettingsPage
          load={load}
          rename={rename}
          face={face}
          upload={upload}
          makeFace={makeFace}
          loadPhoto={loadPhoto}
          removePhoto={removePhoto}
          restorePhoto={restorePhoto}
          reread={reread}
          cut={cut}
          refreshAuthor={refreshAuthor}
          erase={erase}
          captureAction={captureAction}
          {...(share === undefined ? {} : { share })}
        />
      ),
    },
    { path: "/", element: <FrontPage /> },
  ];
  const router = createMemoryRouter(routes, { initialEntries: ["/settings"] });
  const page = <RouterProvider router={router} />;
  const view = render(
    <SessionContext.Provider value={session}>
      <ShowFaceContext.Provider value={showFace}>
        {sync === undefined ? (
          page
        ) : (
          <BoardSyncContext.Provider value={sync}>{page}</BoardSyncContext.Provider>
        )}
      </ShowFaceContext.Provider>
    </SessionContext.Provider>,
  );
  return { session, router, ...view };
};

const faces = () => screen.getByRole("list", { name: "Your picture" });
const placing = () => screen.getByRole("dialog", { name: "Place your picture" });
const pressUseThis = () =>
  userEvent.click(within(placing()).getByRole("button", { name: "Use this" }));

/** The picture in Place your face arrives at the size given: jsdom draws none. */
function placeLoaded(width = 400, height = 400): HTMLImageElement {
  const img = within(placing()).getByRole("application").querySelector("img")!;
  Object.defineProperty(img, "naturalWidth", { configurable: true, value: width });
  Object.defineProperty(img, "naturalHeight", { configurable: true, value: height });
  fireEvent.load(img);
  return img;
}

beforeEach(() => {
  load.mockReset();
  load.mockResolvedValue({ lists: [] });
  rename.mockReset();
  face.mockReset();
  upload.mockReset();
  makeFace.mockReset();
  cut.mockReset();
  cut.mockImplementation(() => ({ shown: SHOWN, bytes: Promise.resolve(CUT) }));
  showFace.mockReset();
  refreshAuthor.mockReset();
  refreshAuthor.mockResolvedValue({ updated: 0 });
  erase.mockReset();
  firebaseAuth.currentUser = actionUser("u1");
  loadPhoto.mockReset();
  loadPhoto.mockResolvedValue(null);
  removePhoto.mockReset();
  removePhoto.mockResolvedValue({ wasWorn: false, undoUntil: null });
  restorePhoto.mockReset();
  reread.mockClear();
  useCardFaceStoreForTests(memoryStore());
});

describe("faceChoicesOf", () => {
  // The feed's own copies too: since 13.11.2026 nearly every card is one (FaceSection cuts those).
  it("offers the pictures of the lists, once each, with the list they came from", () => {
    const lists = [
      published("A24 films", [
        "https://image.tmdb.org/t/p/w500/1.jpg",
        "https://firebasestorage.googleapis.com/v0/b/x/o/published%2Fa%2Fp?alt=media",
        "https://image.tmdb.org/t/p/w500/2.jpg",
      ]),
      published("Ghibli", ["https://image.tmdb.org/t/p/w500/1.jpg", "https://img/3.jpg"]),
    ];
    expect(faceChoicesOf(lists)).toEqual([
      { url: "https://image.tmdb.org/t/p/w500/1.jpg", from: "A24 films" },
      {
        url: "https://firebasestorage.googleapis.com/v0/b/x/o/published%2Fa%2Fp?alt=media",
        from: "A24 films",
      },
      { url: "https://image.tmdb.org/t/p/w500/2.jpg", from: "A24 films" },
      { url: "https://img/3.jpg", from: "Ghibli" },
    ]);
    const many = Array.from({ length: 20 }, (_, i) => `https://img/${i}.jpg`);
    expect(faceChoicesOf([published("Many", many)])).toHaveLength(12);
  });
});

describe("the site to someone else, the app and a word to us", () => {
  it("shares the site's address, and says so when it went to the clipboard", async () => {
    const share = vi.fn<ShareSite>(async () => "copied");
    open({ kind: "guest", uid: "g1" }, undefined, share);
    onTestFinished(() => sayOnTheSite(null));
    await userEvent.click(screen.getByRole("button", { name: /^Share TierYourLife/ }));
    expect(share).toHaveBeenCalledWith(`${window.location.origin}/`);
    expect(siteNotice()).toEqual({ text: "Link copied" });

    // The share sheet says nothing of itself; a clipboard that refused spells the address out.
    sayOnTheSite(null);
    share.mockResolvedValueOnce("shared");
    await userEvent.click(screen.getByRole("button", { name: /^Share TierYourLife/ }));
    expect(siteNotice()).toBeNull();
    share.mockRejectedValueOnce(new Error("no clipboard"));
    await userEvent.click(screen.getByRole("button", { name: /^Share TierYourLife/ }));
    await waitFor(() =>
      expect(siteNotice()).toEqual({
        text: "Copy the address by hand:",
        address: `${window.location.origin}/`,
        long: true,
      }),
    );
  });

  it("writes to the developer's public address and says it with Copy, and leads to the app", async () => {
    open({ kind: "guest", uid: "g1" });
    onTestFinished(() => sayOnTheSite(null));
    const feedback = screen.getByRole("link", { name: /^Send feedback/ });
    expect(feedback).toHaveAttribute(
      "href",
      "mailto:kellygracelab@gmail.com?subject=TierYourLife%20feedback",
    );
    expect(feedback).toHaveTextContent("Ideas, problems, anything: write to us");
    expect(screen.getByRole("button", { name: /^Share TierYourLife/ })).toHaveTextContent(
      "Send the link to a friend",
    );
    const app = screen.getByRole("link", { name: /^Get the Android app/ });
    expect(app).toHaveAttribute("href", playUrl("settings"));
    expect(app).toHaveTextContent("Free on Google Play");

    // The mail program opens, and the address is said too: a computer often has none.
    const stay = (event: MouseEvent) => event.preventDefault();
    document.addEventListener("click", stay);
    onTestFinished(() => document.removeEventListener("click", stay));
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    fireEvent.click(feedback);
    const notice = siteNotice();
    expect(notice).toMatchObject({ text: "Write to kellygracelab@gmail.com", long: true });
    expect(notice?.action?.text).toBe("Copy");
    notice?.action?.onClick();
    expect(writeText).toHaveBeenCalledWith("kellygracelab@gmail.com");
    await waitFor(() => expect(siteNotice()).toEqual({ text: "Address copied" }));
  });

  it("opens How it works first, and Show the tips again brings the tips back", async () => {
    const tips = memoryStore();
    useTipsStoreForTests(tips);
    onTestFinished(() => {
      useTipsStoreForTests(null);
      sayOnTheSite(null);
    });
    tipsOff();
    open({ kind: "guest", uid: "g1" });
    const how = screen.getByRole("button", { name: /^How it works/ });
    expect(how).toHaveTextContent("Place, play, make your own");
    const card = how.closest("section");
    if (card === null) throw new Error("no card");
    expect(within(card).getAllByRole("button")[0]).toBe(how);
    await userEvent.click(how);
    const dialog = screen.getByRole("dialog", { name: "How it works" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Show the tips again" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(tipWanted("place")).toBe(true);
    expect(siteNotice()).toEqual({ text: "The tips will show again." });
  });
});

describe("SettingsPage", () => {
  it("sends usage statistics until the switch is turned off, guest or not", async () => {
    onTestFinished(() => localStorage.removeItem(USAGE_OFF_KEY));
    open({ kind: "guest", uid: "g1" });
    const usageSwitch = screen.getByRole("switch", { name: /Send usage statistics/ });
    expect(usageSwitch).toBeChecked();
    expect(
      screen.getByText("Anonymous counts of what is used, without your account"),
    ).toBeInTheDocument();
    await userEvent.click(usageSwitch);
    expect(usageSwitch).not.toBeChecked();
    expect(localStorage.getItem(USAGE_OFF_KEY)).toBe("1");
    await userEvent.click(usageSwitch);
    expect(usageSwitch).toBeChecked();
    expect(localStorage.getItem(USAGE_OFF_KEY)).toBeNull();
  });

  it("asks a guest to sign in, and still offers the theme and the privacy policy", () => {
    open({ kind: "guest", uid: "g1" });
    expect(screen.getByText("Sign in to keep your lists on every device.")).toBeInTheDocument();
    // It says what else the account keeps, and that theme, colour and language need none
    // (Designer, 25.11); the lists on every device are said once, in the title (26.11).
    expect(
      screen.getByText(
        "Also your name and picture. Theme, colour and language work without an account.",
      ),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/every device|all your devices/)).toHaveLength(1);
    expect(screen.queryByText(/change your settings/)).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeInTheDocument();
    // The theme is this device's, signed in or not: nothing says an account keeps it.
    expect(screen.getByText("Kept on this device, signed in or not.")).toBeInTheDocument();
    expect(screen.queryByText(/theme belong/)).toBeNull();
    expect(screen.getByRole("link", { name: /Privacy policy/ })).toHaveAttribute(
      "href",
      "/privacy.html",
    );
    expect(screen.queryByLabelText("Name")).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete account" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Your account" })).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  // Design D11: the cards' headings are the site's section labels, as a
  // section's TOPICS and LISTS are; the page's own title stays its h1.
  it("titles every card with the site's section label, under the page's one heading", () => {
    open();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const titles = screen.getAllByRole("heading", { level: 2 });
    expect(titles.map((title) => title.textContent)).toEqual(
      expect.arrayContaining(["Your data", "Hidden", "Privacy", "Theme", "Language"]),
    );
    for (const title of titles) expect(title).toHaveClass("section-label");
  });

  it("greys out a guest's sign-in while it is under way, and says so when it fails", async () => {
    let answer: (value: Awaited<ReturnType<Session["signIn"]>>) => void = () => undefined;
    const { session } = open({ kind: "guest", uid: "g1" });
    vi.mocked(session.signIn).mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const button = screen.getByRole("button", { name: "Continue with Google" });
    await userEvent.click(button);
    expect(button).toBeDisabled();
    act(() => answer({ kind: "failed", code: "auth/network-request-failed" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not sign in. Try again.");
    expect(button).toBeEnabled();
  });

  it("holds the guest card's place while Firebase says who is here, with the theme already usable", () => {
    open(null);
    const pending = document.querySelector(".settings__card[aria-busy]");
    expect(pending).not.toBeNull();
    expect(pending?.querySelectorAll(".skeleton")).toHaveLength(4);
    expect(screen.queryByText("Sign in to keep your lists on every device.")).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "Theme" })).toBeInTheDocument();
  });

  it("saves a new name, tells the shell and the published lists, and says so for a moment", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    rename.mockImplementation(async (name) => name);
    const { session } = open();
    // "Your public lists" is gone, and the tabs that led there with it.
    expect(screen.queryByRole("navigation", { name: "Your account" })).toBeNull();
    const field = screen.getByLabelText("Name");
    expect(field).toHaveValue("Danylo");
    expect(screen.getByText("6/24")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();

    await userEvent.clear(field);
    expect(screen.getByText(/A name is needed/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    await userEvent.type(field, "  Dan  Petrov ");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(rename).toHaveBeenCalledWith("Dan Petrov");
    expect(await screen.findByRole("status")).toHaveTextContent("Saved.");
    expect(field).toHaveValue("Dan Petrov");
    expect(session.refresh).toHaveBeenCalledTimes(1);
    expect(refreshAuthor).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(SAVED_NOTE_MS));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("names a name that could not be saved with a way to try again, and Cancel brings the old one back", async () => {
    rename.mockRejectedValueOnce(new Error("auth/network-request-failed"));
    rename.mockImplementationOnce(async (name) => name);
    open();
    const field = screen.getByLabelText("Name");
    await userEvent.type(field, "!");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Your name is unchanged");
    expect(field).toHaveValue("Danylo!");

    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Saved.");
    expect(rename).toHaveBeenCalledTimes(2);

    await userEvent.type(field, "?");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(field).toHaveValue("Danylo");
  });

  it("counts the name to 24, where the counter turns red and typing stops; a longer Google name starts cut", async () => {
    open({ ...member, displayName: "Danylo Petrov of the Very Long Name" });
    const field = screen.getByLabelText("Name");
    expect(field).toHaveValue("Danylo Petrov of the Ver");
    expect(screen.getByText("24/24")).toHaveClass("settings__counter--full");
    // The cut name is a change of its own, as on the phone, and nothing to cancel.
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();

    await userEvent.type(field, "y");
    expect(field).toHaveValue("Danylo Petrov of the Ver");
    await userEvent.type(field, "{Backspace}");
    expect(screen.getByText("23/24")).not.toHaveClass("settings__counter--full");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(field).toHaveValue("Danylo Petrov of the Ver");
  });

  it("leaves out a card whose picture no longer loads", async () => {
    load.mockResolvedValue({
      lists: [published("A24 films", ["https://img/gone.jpg", "https://img/2.jpg"])],
    });
    open();
    const cards = await within(faces()).findAllByRole("button", { name: "Card from A24 films" });
    expect(cards).toHaveLength(2);
    fireEvent.error(cards[0]!.querySelector("img")!);
    const left = within(faces()).getAllByRole("button", { name: "Card from A24 films" });
    expect(left).toHaveLength(1);
    expect(left[0]!.querySelector("img")).toHaveAttribute("src", "https://img/2.jpg");
  });

  it("offers the letter and the cards of the person's lists; a card left in the middle is worn where it lives", async () => {
    load.mockResolvedValue({
      lists: [published("A24 films", ["https://img/1.jpg", "https://img/2.jpg"])],
    });
    let saveFace = () => undefined as void;
    face.mockImplementationOnce(() => new Promise((resolve) => (saveFace = resolve)));
    face.mockResolvedValue(undefined);
    const { session } = open({ ...member, photoUrl: "https://img/2.jpg" });
    expect(
      await within(faces()).findAllByRole("button", { name: "Card from A24 films" }),
    ).toHaveLength(2);
    const buttons = within(faces()).getAllByRole("button");
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
    expect(buttons[0]).toHaveAccessibleName("Just the letter");
    expect(buttons[0]).toHaveTextContent("D");

    // A card is placed first, then worn as it is, on the account and in the header at once.
    await userEvent.click(buttons[1]!);
    expect(face).not.toHaveBeenCalled();
    expect(within(placing()).getByRole("application").querySelector("img")).toHaveAttribute(
      "src",
      "https://img/1.jpg",
    );
    placeLoaded();
    await pressUseThis();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(showFace).toHaveBeenCalledWith("https://img/1.jpg");
    expect(face).toHaveBeenCalledWith("https://img/1.jpg");
    expect(cut).not.toHaveBeenCalled();

    // While it is saved, nothing else is taken.
    await userEvent.click(buttons[2]!);
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(buttons[0]!);
    expect(face).toHaveBeenCalledTimes(1);
    // A slow save says it is under way, so a tap that does nothing is not taken for a fault.
    expect(screen.getByRole("status")).toHaveTextContent("Saving…");

    act(() => saveFace());
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved."));
    expect(session.refresh).toHaveBeenCalled();
    expect(refreshAuthor).toHaveBeenCalled();
    expect(showFace).toHaveBeenLastCalledWith(undefined);

    await userEvent.click(buttons[0]!);
    expect(showFace).toHaveBeenCalledWith(null);
    expect(face).toHaveBeenLastCalledWith(null);
  });

  it("says so when the lists for the cards did not come, and Try again asks once more", async () => {
    load.mockRejectedValueOnce(new Error("offline"));
    load.mockResolvedValueOnce({ lists: [published("A24 films", ["https://img/1.jpg"])] });
    open();
    const alert = await within(faces()).findByRole("alert");
    expect(alert).toHaveTextContent("Couldn’t load your published lists.");
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(
      await within(faces()).findByRole("button", { name: "Card from A24 films" }),
    ).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("cuts a card that was zoomed or moved on this device, and sends the square up", async () => {
    const layout = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue({ left: 0, top: 0, width: 240, height: 240 } as DOMRect);
    load.mockResolvedValue({ lists: [published("A24 films", ["https://img/1.jpg"])] });
    upload.mockResolvedValue({ pictureId: "p2", previewUrl: "blob:p2" });
    makeFace.mockResolvedValue({ url: "https://faces/p2.jpg" });
    face.mockResolvedValue(undefined);
    open();
    const card = await within(faces()).findByRole("button", { name: /Card from/ });

    await userEvent.click(card);
    const img = placeLoaded(400, 400);
    await userEvent.keyboard("+");
    await pressUseThis();
    expect(cut).toHaveBeenCalledWith(img, { left: 18, top: 18, side: 364 });
    expect(showFace).toHaveBeenCalledWith(SHOWN);
    await waitFor(() => expect(face).toHaveBeenCalledWith("https://faces/p2.jpg"));
    expect(upload).toHaveBeenCalledWith(CUT);
    expect(makeFace).toHaveBeenCalledWith("p2", false);

    // Lost on the way up: a card's square has no file name to give.
    upload.mockRejectedValue(new PictureRefused("upload"));
    await screen.findByText("Saved.");
    await userEvent.click(card);
    placeLoaded(400, 400);
    await userEvent.keyboard("+");
    await pressUseThis();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn’t save — the server didn’t answer.",
    );
    expect(showFace).toHaveBeenLastCalledWith(undefined);
    layout.mockRestore();
  });

  it("takes a photo from the device: placed, cut here, and shown at once while it goes up", async () => {
    let sent = (_picture: UploadedPicture) => undefined as void;
    upload.mockImplementationOnce(() => new Promise((resolve) => (sent = resolve)));
    makeFace.mockResolvedValue({ url: "https://faces/p1.jpg" });
    face.mockResolvedValue(undefined);
    refreshAuthor.mockResolvedValue(undefined);
    const created = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:me");
    const revoked = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    open();
    const picker = await screen.findByLabelText("A photo from the gallery");
    const file = new File(["x"], "me.jpg", { type: "image/jpeg" });
    const choose = async () => {
      await userEvent.upload(picker, file);
      placeLoaded(1000, 500);
      await pressUseThis();
    };

    await userEvent.upload(picker, file);
    expect(created).toHaveBeenCalledWith(file);
    const img = placeLoaded(1000, 500);
    expect(img).toHaveAttribute("src", "blob:me");
    await pressUseThis();
    // The middle square, cut on the device, on show before anything went up.
    expect(cut).toHaveBeenCalledWith(img, { left: 250, top: 0, side: 500 });
    expect(showFace).toHaveBeenCalledWith(SHOWN);
    expect(revoked).toHaveBeenCalledWith("blob:me");
    await waitFor(() => expect(upload).toHaveBeenCalledWith(CUT));
    expect(face).not.toHaveBeenCalled();
    expect(picker).toBeDisabled();

    act(() => sent({ pictureId: "p1", previewUrl: "blob:p1" }));
    await waitFor(() => expect(face).toHaveBeenCalledWith("https://faces/p1.jpg"));
    expect(makeFace).toHaveBeenCalledWith("p1", true);
    expect(await screen.findByRole("status")).toHaveTextContent(/Saved/);
    expect(within(faces()).getByRole("button", { name: "Your photo" })).toBeInTheDocument();
    await waitFor(() => expect(showFace).toHaveBeenLastCalledWith(undefined));

    // The backend would not have it as a face: the old one comes back.
    upload.mockResolvedValue({ pictureId: "p2", previewUrl: "blob:p2" });
    makeFace.mockRejectedValue(new ApiFailure({ kind: "pictureRefused", because: null }));
    await choose();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "That picture can’t be used. Pick another.",
    );
    expect(showFace).toHaveBeenLastCalledWith(undefined);

    // Lost on the way up: the editor's words, with the file's name.
    upload.mockRejectedValue(new PictureRefused("upload"));
    await choose();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/me\.jpg/));

    upload.mockRejectedValue(new PictureRefused("signIn"));
    await choose();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/Sign in/));
    expect(face).toHaveBeenCalledTimes(1);
    created.mockRestore();
    revoked.mockRestore();
  });

  it("turns away what is not a picture, and a photo the browser cannot draw, before anything goes up", async () => {
    const user = userEvent.setup({ applyAccept: false });
    open();
    const picker = await screen.findByLabelText("A photo from the gallery");
    await user.upload(picker, new File(["x"], "notes.txt", { type: "text/plain" }));
    expect(screen.getByRole("alert")).toHaveTextContent("notes.txt is not a picture.");
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.upload(picker, new File(["x"], "me.heic", { type: "image/heic" }));
    fireEvent.error(within(placing()).getByRole("application").querySelector("img")!);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent("me.heic is not a picture.");
    expect(upload).not.toHaveBeenCalled();
    expect(showFace).not.toHaveBeenCalled();
  });

  it("keeps the face when the placing is cancelled, or the square cannot be cut", async () => {
    load.mockResolvedValue({ lists: [published("A24 films", ["https://img/1.jpg"])] });
    open();
    await userEvent.click(await within(faces()).findByRole("button", { name: /Card from/ }));
    await userEvent.click(within(placing()).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(face).not.toHaveBeenCalled();

    cut.mockImplementation(() => {
      throw new DOMException("The canvas has been tainted", "SecurityError");
    });
    await userEvent.upload(
      screen.getByLabelText("A photo from the gallery"),
      new File(["x"], "me.jpg", { type: "image/jpeg" }),
    );
    placeLoaded();
    await pressUseThis();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That picture can’t be used. Pick another.",
    );
    expect(upload).not.toHaveBeenCalled();
    expect(face).not.toHaveBeenCalled();
    expect(showFace).not.toHaveBeenCalledWith(SHOWN);
  });

  it("says when there is nothing to pick from, and names a face that was refused", async () => {
    load.mockResolvedValue({ lists: [published("A24 films", ["https://img/1.jpg"])] });
    face.mockRejectedValue(new Error("no"));
    open();
    await userEvent.click(await within(faces()).findByRole("button", { name: /Card from/ }));
    placeLoaded();
    await pressUseThis();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t save");
    expect(showFace).toHaveBeenLastCalledWith(undefined);
    expect(within(faces()).getByRole("button", { name: "Just the letter" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    load.mockResolvedValue({ lists: [] });
    open({ ...member, uid: "u2" });
    expect(await screen.findByText(/Publish a list and its pictures/)).toBeInTheDocument();
  });

  // Danylo, 19.11.2026: the letter took the uploaded photo away for good. The account keeps it now.
  it("keeps the account's photo as a choice after the letter, and puts it back with a press", async () => {
    const PHOTO = "https://faces/p1.jpg";
    loadPhoto.mockResolvedValue({ pictureId: "p1", url: PHOTO, setAt: 1 });
    load.mockResolvedValue({ lists: [published("A24 films", ["https://img/1.jpg"])] });
    face.mockResolvedValue(undefined);
    const worn = open({ ...member, photoUrl: PHOTO });
    await within(faces()).findByRole("button", { name: "Card from A24 films" });
    // Letter, Your photo, then the cards; the upload's own button is the file field's.
    expect(
      within(faces())
        .getAllByRole("button")
        .map((b) => [b.getAttribute("aria-label"), b.getAttribute("aria-pressed")]),
    ).toEqual([
      ["Just the letter", "false"],
      ["Your photo", "true"],
      ["Card from A24 films", "false"],
    ]);
    await userEvent.click(within(faces()).getByRole("button", { name: "Just the letter" }));
    expect(face).toHaveBeenLastCalledWith(null);
    worn.unmount();

    // The letter worn now: the photo waits on its tile, and a press wears it, no placing.
    open({ ...member, photoUrl: null });
    const photo = await within(faces()).findByRole("button", { name: "Your photo" });
    expect(photo).toHaveAttribute("aria-pressed", "false");
    expect(within(faces()).getByRole("button", { name: "Just the letter" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(photo);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(showFace).toHaveBeenCalledWith(PHOTO);
    expect(face).toHaveBeenLastCalledWith(PHOTO);
    expect(upload).not.toHaveBeenCalled();
  });

  it("cuts a card of the feed's own copies, checks its tile, and leaves the account's photo be", async () => {
    const PHOTO = "https://faces/p1.jpg";
    const COPY =
      "https://firebasestorage.googleapis.com/v0/b/tieryourlife.firebasestorage.app/o/published%2Fl1%2Fc1?alt=media";
    loadPhoto.mockResolvedValue({ pictureId: "p1", url: PHOTO, setAt: 1 });
    load.mockResolvedValue({ lists: [published("A24 films", [COPY])] });
    upload.mockResolvedValue({ pictureId: "p3", previewUrl: "blob:p3" });
    makeFace.mockResolvedValue({ url: "https://faces/p3.jpg", photo: null });
    face.mockResolvedValue(undefined);
    const first = open({ ...member, photoUrl: PHOTO });
    await userEvent.click(await within(faces()).findByRole("button", { name: /Card from/ }));
    placeLoaded();
    await pressUseThis();
    // Left in the middle, and cut all the same: a republish takes the feed's copy away.
    // Not an upload: the account's photo stays as it is.
    expect(cut).toHaveBeenCalled();
    await waitFor(() => expect(face).toHaveBeenCalledWith("https://faces/p3.jpg"));
    expect(makeFace).toHaveBeenCalledWith("p3", false);
    first.unmount();

    open({ ...member, photoUrl: "https://faces/p3.jpg" });
    const card = await within(faces()).findByRole("button", { name: /Card from/ });
    expect(card).toHaveAttribute("aria-pressed", "true");
    const photo = await within(faces()).findByRole("button", { name: "Your photo" });
    expect(photo).toHaveAttribute("aria-pressed", "false");
    expect(photo.querySelector("img")).toHaveAttribute("src", PHOTO);
  });

  // QA 19.11, D15: worn where it lived, the feed's copy went with an unpublish and broke the face.
  it("cuts a card of our own pictures left in the middle, by the site's address too", async () => {
    const COPY = "https://tieryourlife.web.app/img/original/published/l1/c1";
    loadPhoto.mockResolvedValue(null);
    load.mockResolvedValue({ lists: [published("A24 films", [COPY])] });
    upload.mockResolvedValue({ pictureId: "p4", previewUrl: "blob:p4" });
    makeFace.mockResolvedValue({ url: "https://faces/p4.jpg", photo: null });
    face.mockResolvedValue(undefined);
    open({ ...member, photoUrl: null });
    await userEvent.click(await within(faces()).findByRole("button", { name: /Card from/ }));
    placeLoaded();
    await pressUseThis();
    expect(cut).toHaveBeenCalled();
    await waitFor(() => expect(face).toHaveBeenCalledWith("https://faces/p4.jpg"));
    expect(makeFace).toHaveBeenCalledWith("p4", false);
    expect(face).not.toHaveBeenCalledWith(COPY);
  });

  it("removes the photo at once, the letter worn if it was, and Undo brings it back worn", async () => {
    const PHOTO = "https://faces/p1.jpg";
    const SLOT = { pictureId: "p1", url: PHOTO, setAt: 1 };
    loadPhoto.mockResolvedValue(SLOT);
    removePhoto.mockResolvedValue({ wasWorn: true, undoUntil: 600_000 });
    restorePhoto.mockResolvedValue({ kind: "restored", photo: SLOT, wasWorn: true });
    face.mockResolvedValue(undefined);
    open({ ...member, photoUrl: PHOTO });
    onTestFinished(() => sayOnTheSite(null));
    await within(faces()).findByRole("button", { name: "Your photo" });

    await userEvent.click(screen.getByRole("button", { name: "Remove your photo" }));
    expect(removePhoto).toHaveBeenCalledTimes(1);
    expect(showFace).toHaveBeenCalledWith(null);
    expect(within(faces()).queryByRole("button", { name: "Your photo" })).toBeNull();
    await waitFor(() => expect(siteNotice()?.text).toBe("Photo removed"));
    expect(face).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole("button", { name: "Remove your photo" })).toBeNull();

    // Undo: the account puts it back, and it is worn again, as from its tile.
    await act(async () => siteNotice()?.action?.onClick());
    expect(restorePhoto).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(face).toHaveBeenLastCalledWith(PHOTO));
    expect(within(faces()).getByRole("button", { name: "Your photo" })).toBeInTheDocument();
  });

  it("says when the photo can no longer come back, and when it was not removed", async () => {
    const PHOTO = "https://faces/p1.jpg";
    loadPhoto.mockResolvedValue({ pictureId: "p1", url: PHOTO, setAt: 1 });
    restorePhoto.mockResolvedValue({ kind: "gone" });
    open({ ...member, photoUrl: null });
    onTestFinished(() => sayOnTheSite(null));
    await userEvent.click(await screen.findByRole("button", { name: "Remove your photo" }));
    await waitFor(() => expect(siteNotice()?.text).toBe("Photo removed"));
    expect(face).not.toHaveBeenCalled();
    await act(async () => siteNotice()?.action?.onClick());
    expect(await screen.findByRole("alert")).toHaveTextContent("Too late to bring the photo back.");
    expect(within(faces()).queryByRole("button", { name: "Your photo" })).toBeNull();

    // Offline: nothing was removed, and the photo stays where it was.
    loadPhoto.mockResolvedValue({ pictureId: "p2", url: "https://faces/p2.jpg", setAt: 2 });
    removePhoto.mockRejectedValue(new Error("offline"));
    open({ ...member, uid: "u2", photoUrl: null });
    const second = screen.getAllByRole("list", { name: "Your picture" }).at(-1)!;
    await within(second).findByRole("button", { name: "Your photo" });
    const removes = screen.getAllByRole("button", { name: "Remove your photo" });
    await userEvent.click(removes.at(-1)!);
    await waitFor(() =>
      expect(within(second).getByRole("button", { name: "Your photo" })).toBeInTheDocument(),
    );
    expect(screen.getAllByRole("alert").at(-1)).toHaveTextContent("Couldn’t save");
  });

  // QA 19.11, D13: the face is worn by the site's address, the slot names Storage's.
  it("marks the photo worn when the face is the same picture by another address", async () => {
    const STORED =
      "https://firebasestorage.googleapis.com/v0/b/tieryourlife.firebasestorage.app/o/avatars%2Fu1%2Fp1?alt=media";
    loadPhoto.mockResolvedValue({ pictureId: "p1", url: STORED, setAt: 1 });
    open({ ...member, photoUrl: "https://tieryourlife.web.app/img/original/avatars/u1/p1" });
    const photo = await within(faces()).findByRole("button", { name: "Your photo" });
    await waitFor(() => expect(photo).toHaveAttribute("aria-pressed", "true"));
    expect(within(faces()).getByRole("button", { name: "Just the letter" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  // QA 19.11, D12: the server may have removed it before it failed; the page shows what it has.
  it("reads the photo and the face again when the server failed a removal", async () => {
    const PHOTO = "https://faces/p1.jpg";
    loadPhoto.mockResolvedValue({ pictureId: "p1", url: PHOTO, setAt: 1 });
    removePhoto.mockRejectedValue(new Error("503"));
    open({ ...member, photoUrl: PHOTO });
    await userEvent.click(await screen.findByRole("button", { name: "Remove your photo" }));
    await waitFor(() => expect(reread).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(loadPhoto).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(showFace).toHaveBeenLastCalledWith(undefined));
  });

  it("keeps the back-up on, and says so, when the account would not delete the copy", async () => {
    load.mockResolvedValue({ lists: [] });
    const setBackUp = vi.fn<BoardSyncControls["setBackUp"]>(() => Promise.reject(new Error("no")));
    open(member, {
      ...NOBODY,
      signedIn: true,
      backUp: true,
      setBackUp,
      syncNow: () => Promise.resolve(),
    });
    await userEvent.click(screen.getByLabelText(/Back up my lists/));
    await userEvent.click(screen.getByRole("button", { name: "Stop and delete" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The copy could not be deleted, so backup stays on. Try again.",
    );
    expect(setBackUp).toHaveBeenCalledWith(false);
    // The dialog stays for another go, and the switch never moved.
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText(/Back up my lists/)).toBeChecked();

    setBackUp.mockResolvedValueOnce(undefined);
    await userEvent.click(screen.getByRole("button", { name: "Stop and delete" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("deletes the account only after Delete for good, then leaves as a guest", async () => {
    erase.mockResolvedValue(undefined);
    // A ranking the account kept, and one a guest finished here.
    window.localStorage.setItem(
      "tyl:ranking:l1",
      JSON.stringify({ code: "aaaaaaaa", claimToken: "t", claimedBy: "u1" }),
    );
    window.localStorage.setItem(
      "tyl:ranking:l2",
      JSON.stringify({ code: "bbbbbbbb", claimToken: "t" }),
    );
    const { session, router } = open();
    await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
    const dialog = screen.getByRole("dialog", { name: "Delete this account?" });
    expect(dialog).toHaveTextContent("This cannot be undone.");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(erase).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    expect(erase).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Front page")).toBeInTheDocument();
    expect(session.signOut).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe("/");
    expect(router.state.location.state).toEqual({ accountDeleted: true });
    // The next person on this browser never reads, nor claims, the deleted account's ranking.
    expect(window.localStorage.getItem("tyl:ranking:l1")).toBeNull();
    expect(window.localStorage.getItem("tyl:ranking:l2")).not.toBeNull();
  });

  // Audit WB01/W01 (03.12): eraseConfirmationIsBoundToOriginalSession.
  it("deletes only the account that confirmed it, and leaves the one signed in since as it is", async () => {
    const answer = deferred<void>();
    erase.mockReturnValue(answer.promise);
    window.localStorage.setItem(
      "tyl:ranking:l1",
      JSON.stringify({ code: "aaaaaaaa", claimToken: "t", claimedBy: "u1" }),
    );
    window.localStorage.setItem(
      "tyl:ranking:l3",
      JSON.stringify({ code: "cccccccc", claimToken: "t", claimedBy: "u2" }),
    );
    const { session, router } = open();
    await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    expect(erase).toHaveBeenCalledTimes(1);
    expect(erase.mock.calls[0]![0].uid).toBe("u1");

    // B signs in on another tab while A's deletion is on its way.
    firebaseAuth.currentUser = actionUser("u2");
    await act(async () => answer.resolve());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // B stays signed in, on the page, with its own things.
    expect(session.signOut).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/settings");
    expect(window.localStorage.getItem("tyl:ranking:l3")).not.toBeNull();
    // A is gone on the server, so its things go from here too.
    expect(window.localStorage.getItem("tyl:ranking:l1")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("calls the deletion off, quietly, once the account that confirmed it is no longer here", async () => {
    const answer = deferred<void>();
    erase.mockImplementation(() =>
      answer.promise.then(() => {
        throw new ApiFailure({ kind: "notSignedIn" });
      }),
    );
    const { session } = open();
    await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    firebaseAuth.currentUser = actionUser("u2");
    await act(async () => answer.resolve());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(session.signOut).not.toHaveBeenCalled();
  });

  it("sends no deletion when another account is signed in by the time Delete for good is pressed", async () => {
    const { session } = open();
    await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
    firebaseAuth.currentUser = actionUser("u2");
    await userEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    expect(erase).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(session.signOut).not.toHaveBeenCalled();
  });

  it("says when the account was not deleted, in the card, with the dialog gone", async () => {
    erase.mockRejectedValue(new Error("503"));
    open();
    await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("nothing was changed");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the Hidden section with the app's empty state while nothing is hidden", () => {
    useHiddenStoreForTests(memoryStore());
    open();
    expect(screen.getByRole("heading", { name: "Hidden" })).toBeInTheDocument();
    expect(screen.getByText("Everything is showing")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Hidden" })).toBeNull();
  });

  it("lists what is hidden on this device, for a guest too, and shows it again", async () => {
    const store = memoryStore();
    store.write(
      HIDDEN_KEY,
      JSON.stringify({
        lists: [{ id: "l1", title: "Ghibli, ranked" }],
        authors: [
          { uid: "u2", name: "someone" },
          { uid: "u3", name: "" },
        ],
      }),
    );
    useHiddenStoreForTests(store);
    open({ kind: "guest", uid: "g1" });
    const card = screen.getByRole("list", { name: "Hidden" });
    expect(card).toHaveTextContent("Ghibli, ranked");
    expect(card).toHaveTextContent("Everything from someone");
    // Somebody known by no name is somebody, not a gap.
    expect(card).toHaveTextContent("Everything from Someone");
    await userEvent.click(within(card).getAllByRole("button", { name: "Show again" })[2]!);
    const [first, second] = within(card).getAllByRole("button", { name: "Show again" });
    await userEvent.click(first!);
    expect(card).not.toHaveTextContent("Ghibli, ranked");
    await userEvent.click(second!);
    expect(screen.queryByRole("list", { name: "Hidden" })).toBeNull();
    expect(store.read(HIDDEN_KEY)).toBeNull();
    useHiddenStoreForTests(memoryStore());
  });

  it("signs out from here too", async () => {
    const { session } = open();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(session.signOut).toHaveBeenCalledTimes(1);
  });
});

describe("SettingsPage on a phone", () => {
  // jsdom has no matchMedia: a phone answers every max-width query, and never turns.
  const phone = (query: string) =>
    ({
      matches: query.includes("max-width"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }) as unknown as MediaQueryList;

  beforeEach(() => {
    vi.stubGlobal("matchMedia", phone);
    onTestFinished(() => {
      vi.unstubAllGlobals();
      localStorage.removeItem(THEME_KEY);
      delete document.documentElement.dataset.theme;
    });
  });

  it("asks a guest to sign in in one card at the top, beside the person", () => {
    open({ kind: "guest", uid: "g1" });
    const card = screen
      .getByText("Sign in to keep your lists on every device.")
      .closest("section")!;
    expect(card).toHaveClass("settings__card--row");
    expect(within(card).getByRole("button", { name: "Continue with Google" })).toBeEnabled();
    expect(document.querySelector(".settings__card")).toBe(card);
  });

  it("has the theme, the colour and the language as a row each, saying what each is now", () => {
    open({ kind: "guest", uid: "g1" });
    // The choices wait in their sheets.
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByRole("button", { name: "Theme" })).toHaveAccessibleDescription("System");
    expect(screen.getByRole("button", { name: "Colour" })).toHaveAccessibleDescription("Lavender");
    for (const name of ["Theme", "Colour"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-haspopup", "dialog");
    }
  });

  it("opens the theme in a sheet; a press chooses and closes it, the arrows only choose", async () => {
    open({ kind: "guest", uid: "g1" });
    const row = screen.getByRole("button", { name: "Theme" });
    await userEvent.click(row);
    const sheet = screen.getByRole("dialog", { name: "Theme" });
    // The focus starts on what is chosen now, and the guest's note is there.
    expect(within(sheet).getByRole("radio", { name: "System" })).toHaveFocus();
    expect(within(sheet).getByText("Kept on this device, signed in or not.")).toBeInTheDocument();
    await userEvent.keyboard("{ArrowUp}");
    expect(within(sheet).getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(screen.getByRole("dialog", { name: "Theme" })).toBeInTheDocument();

    await userEvent.click(within(sheet).getByRole("radio", { name: "Light" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem(THEME_KEY)).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(row).toHaveAccessibleDescription("Light");
    expect(row).toHaveFocus();
  });

  it("opens the colour in a sheet that stays for another try, and Done closes it", async () => {
    open({ kind: "guest", uid: "g1" });
    await userEvent.click(screen.getByRole("button", { name: "Colour" }));
    const sheet = screen.getByRole("dialog", { name: "Colour" });
    expect(within(sheet).getByRole("radiogroup", { name: "Colour" })).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes a sheet on Escape", async () => {
    open({ kind: "guest", uid: "g1" });
    await userEvent.click(screen.getByRole("button", { name: "Theme" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
