/**
 * What a search engine is told of the pages it may show (audit WB30): the
 * words of each page's title and description, in the page's language, with
 * what people look for there ("tier list", "тир-лист"). Marketing's words of
 * 25.12.2026. Pure words: searchEngines.ts chooses among them.
 */

export interface TitleAndDescription {
  title: string;
  description: string;
}

/** A house list's words, `{title}` being the list's and `{n}` its count of cards. */
export interface ListWords extends TitleAndDescription {
  /** For a list whose own title is too long for [title]. */
  titleShort: string;
  /** With `{names}`, two or three of its cards. */
  descriptionWithNames: string;
}

export interface SearchWords {
  about: TitleAndDescription;
  /** `{section}` and `{n}`, how many lists; [descriptionOne] says no number. */
  section: TitleAndDescription & {
    descriptionOne: string;
    /** Instead of a section's name, by its id, where that says too little. */
    titleNames: Readonly<Record<string, string>>;
  };
  /** `{topic}`, its `{section}` and `{n}`. */
  topic: TitleAndDescription & { descriptionShort: string; descriptionOne: string };
  list: {
    plain: ListWords;
    /** A title that ends with a question mark; */
    question: ListWords;
    /** one with a colon in it already; */
    titleHasColon: ListWords;
    /** and one that says it is a tier list itself. */
    hasTierList: ListWords;
  };
  /** Between two names in a row. */
  comma: string;
}

const WORDS: Readonly<Record<string, SearchWords>> = {
  en: {
    about: {
      title: "About TierYourLife, a site and app for tier lists",
      description:
        "What TierYourLife is, where its pictures and facts come from, and how to delete your account.",
    },
    section: {
      title: "{section} tier lists to rank",
      description:
        "{section} tier lists, {n} in all. Pick one and rank the cards from S to D, or settle it in duels. No account needed.",
      descriptionOne:
        "{section} tier lists. Pick one and rank the cards from S to D, or settle it in duels. No account needed.",
      titleNames: { other: "Flag, country and other", people: "Famous people" },
    },
    topic: {
      title: "{topic} tier lists to rank",
      description:
        "{topic} tier lists ({section}), {n} in all. Pick one and rank the cards from S to D, or settle it in duels. No account needed.",
      descriptionShort:
        "{topic} tier lists, {n} in all. Pick one and rank the cards from S to D, or settle it in duels. No account needed.",
      descriptionOne:
        "{topic} tier lists ({section}). Pick one and rank the cards from S to D, or settle it in duels. No account needed.",
    },
    list: {
      plain: {
        title: "{title} tier list maker",
        titleShort: "{title} tier list",
        description:
          "{title}: a tier list, {n} cards. Rank them from S to D or settle it in duels. No account needed.",
        descriptionWithNames:
          "{title}: a tier list, {n} cards. Among them: {names}. Rank them from S to D or settle it in duels. No account needed.",
      },
      question: {
        title: "{title} Tier list",
        titleShort: "{title}",
        description:
          "{title} A tier list, {n} cards. Rank them from S to D or settle it in duels. No account needed.",
        descriptionWithNames:
          "{title} A tier list, {n} cards. Among them: {names}. Rank them from S to D or settle it in duels. No account needed.",
      },
      titleHasColon: {
        title: "{title} tier list maker",
        titleShort: "{title} tier list",
        description:
          "{title} — a tier list, {n} cards. Rank them from S to D or settle it in duels. No account needed.",
        descriptionWithNames:
          "{title} — a tier list, {n} cards. Among them: {names}. Rank them from S to D or settle it in duels. No account needed.",
      },
      hasTierList: {
        title: "{title}: rank it your way",
        titleShort: "{title}",
        description:
          "{title}, {n} cards. Rank them from S to D or settle it in duels. No account needed.",
        descriptionWithNames:
          "{title}, {n} cards. Among them: {names}. Rank them from S to D or settle it in duels. No account needed.",
      },
    },
    comma: ", ",
  },
  ru: {
    about: {
      title: "О TierYourLife: сайт и приложение для тир-листов",
      description:
        "Что такое TierYourLife, откуда берутся картинки и сведения и как удалить аккаунт.",
    },
    section: {
      title: "{section}: готовые тир-листы",
      description:
        "{section}: готовые тир-листы ({n}). Выберите любой и разложите карточки от S до D или сравните в дуэлях. Аккаунт не нужен.",
      descriptionOne:
        "{section}: готовые тир-листы. Выберите любой и разложите карточки от S до D или сравните в дуэлях. Аккаунт не нужен.",
      titleNames: { other: "Флаги, страны и другое", people: "Известные люди" },
    },
    topic: {
      title: "{topic}: готовые тир-листы",
      description:
        "{topic} ({section}): готовые тир-листы ({n}). Выберите любой и разложите карточки от S до D или сравните в дуэлях. Аккаунт не нужен.",
      descriptionShort:
        "{topic}: готовые тир-листы ({n}). Выберите любой и разложите карточки от S до D или сравните в дуэлях. Аккаунт не нужен.",
      descriptionOne:
        "{topic} ({section}): готовые тир-листы. Выберите любой и разложите карточки от S до D или сравните в дуэлях. Аккаунт не нужен.",
    },
    list: {
      plain: {
        title: "{title}: составить тир-лист",
        titleShort: "{title}: тир-лист",
        description:
          "{title}: тир-лист, карточек: {n}. Разложите их от S до D или сравните в дуэлях. Аккаунт не нужен.",
        descriptionWithNames:
          "{title}: тир-лист, карточек: {n}. Среди них: {names}. Разложите их от S до D или сравните в дуэлях. Аккаунт не нужен.",
      },
      question: {
        title: "{title} Тир-лист",
        titleShort: "{title}",
        description:
          "{title} Тир-лист, карточек: {n}. Разложите их от S до D или сравните в дуэлях. Аккаунт не нужен.",
        descriptionWithNames:
          "{title} Тир-лист, карточек: {n}. Среди них: {names}. Разложите их от S до D или сравните в дуэлях. Аккаунт не нужен.",
      },
      titleHasColon: {
        title: "{title} — составить тир-лист",
        titleShort: "{title} — тир-лист",
        description:
          "{title} — тир-лист, карточек: {n}. Разложите их от S до D или сравните в дуэлях. Аккаунт не нужен.",
        descriptionWithNames:
          "{title} — тир-лист, карточек: {n}. Среди них: {names}. Разложите их от S до D или сравните в дуэлях. Аккаунт не нужен.",
      },
      hasTierList: {
        title: "{title}: разложите по-своему",
        titleShort: "{title}",
        description:
          "{title}, карточек: {n}. Разложите их от S до D или сравните в дуэлях. Аккаунт не нужен.",
        descriptionWithNames:
          "{title}, карточек: {n}. Среди них: {names}. Разложите их от S до D или сравните в дуэлях. Аккаунт не нужен.",
      },
    },
    comma: ", ",
  },
  uk: {
    about: {
      title: "Про TierYourLife: сайт і застосунок для тір-листів",
      description:
        "Що таке TierYourLife, звідки беруться картинки й відомості та як видалити акаунт.",
    },
    section: {
      title: "{section}: готові тір-листи (tier list)",
      description:
        "{section}: готові тір-листи ({n}). Оберіть будь-який і розкладіть картки від S до D або порівняйте в дуелях. Акаунт не потрібен.",
      descriptionOne:
        "{section}: готові тір-листи. Оберіть будь-який і розкладіть картки від S до D або порівняйте в дуелях. Акаунт не потрібен.",
      titleNames: { other: "Прапори, країни та інше", people: "Відомі люди" },
    },
    topic: {
      title: "{topic}: готові тір-листи (tier list)",
      description:
        "{topic} ({section}): готові тір-листи ({n}). Оберіть будь-який і розкладіть картки від S до D або порівняйте в дуелях. Акаунт не потрібен.",
      descriptionShort:
        "{topic}: готові тір-листи ({n}). Оберіть будь-який і розкладіть картки від S до D або порівняйте в дуелях. Акаунт не потрібен.",
      descriptionOne:
        "{topic} ({section}): готові тір-листи. Оберіть будь-який і розкладіть картки від S до D або порівняйте в дуелях. Акаунт не потрібен.",
    },
    list: {
      plain: {
        title: "{title}: скласти tier list",
        titleShort: "{title}: tier list",
        description:
          "{title}: тір-лист, карток: {n}. Розкладіть їх від S до D або порівняйте в дуелях. Акаунт не потрібен.",
        descriptionWithNames:
          "{title}: тір-лист, карток: {n}. Серед них: {names}. Розкладіть їх від S до D або порівняйте в дуелях. Акаунт не потрібен.",
      },
      question: {
        title: "{title} Tier list",
        titleShort: "{title}",
        description:
          "{title} Тір-лист, карток: {n}. Розкладіть їх від S до D або порівняйте в дуелях. Акаунт не потрібен.",
        descriptionWithNames:
          "{title} Тір-лист, карток: {n}. Серед них: {names}. Розкладіть їх від S до D або порівняйте в дуелях. Акаунт не потрібен.",
      },
      titleHasColon: {
        title: "{title} — скласти tier list",
        titleShort: "{title} — tier list",
        description:
          "{title} — тір-лист, карток: {n}. Розкладіть їх від S до D або порівняйте в дуелях. Акаунт не потрібен.",
        descriptionWithNames:
          "{title} — тір-лист, карток: {n}. Серед них: {names}. Розкладіть їх від S до D або порівняйте в дуелях. Акаунт не потрібен.",
      },
      hasTierList: {
        title: "{title}: розкладіть по-своєму",
        titleShort: "{title}",
        description:
          "{title}, карток: {n}. Розкладіть їх від S до D або порівняйте в дуелях. Акаунт не потрібен.",
        descriptionWithNames:
          "{title}, карток: {n}. Серед них: {names}. Розкладіть їх від S до D або порівняйте в дуелях. Акаунт не потрібен.",
      },
    },
    comma: ", ",
  },
  de: {
    about: {
      title: "Über TierYourLife: Website und App für Tierlists",
      description:
        "Was TierYourLife ist, woher Bilder und Angaben stammen und wie du dein Konto löschst.",
    },
    section: {
      title: "{section}: fertige Tier Lists",
      description:
        "{section}: fertige Tierlists, insgesamt {n}. Such dir eine aus und ordne die Karten von S bis D oder entscheide im Duell. Ohne Konto.",
      descriptionOne:
        "{section}: fertige Tierlists. Such dir eine aus und ordne die Karten von S bis D oder entscheide im Duell. Ohne Konto.",
      titleNames: { other: "Flaggen, Länder und mehr", people: "Berühmte Personen" },
    },
    topic: {
      title: "{topic}: fertige Tier Lists",
      description:
        "{topic} ({section}): fertige Tierlists, insgesamt {n}. Such dir eine aus und ordne die Karten von S bis D oder entscheide im Duell. Ohne Konto.",
      descriptionShort:
        "{topic}: fertige Tierlists, insgesamt {n}. Such dir eine aus und ordne die Karten von S bis D oder entscheide im Duell. Ohne Konto.",
      descriptionOne:
        "{topic} ({section}): fertige Tierlists. Such dir eine aus und ordne die Karten von S bis D oder entscheide im Duell. Ohne Konto.",
    },
    list: {
      plain: {
        title: "{title}: Tier List erstellen",
        titleShort: "{title}: Tier List",
        description:
          "{title}: Tierlist mit {n} Karten. Ordne sie von S bis D oder entscheide im Duell. Ohne Konto.",
        descriptionWithNames:
          "{title}: Tierlist mit {n} Karten. Darunter: {names}. Ordne sie von S bis D oder entscheide im Duell. Ohne Konto.",
      },
      question: {
        title: "{title} Tier List",
        titleShort: "{title}",
        description:
          "{title} Tierlist mit {n} Karten. Ordne sie von S bis D oder entscheide im Duell. Ohne Konto.",
        descriptionWithNames:
          "{title} Tierlist mit {n} Karten. Darunter: {names}. Ordne sie von S bis D oder entscheide im Duell. Ohne Konto.",
      },
      titleHasColon: {
        title: "{title} — Tier List erstellen",
        titleShort: "{title} — Tier List",
        description:
          "{title} — Tierlist mit {n} Karten. Ordne sie von S bis D oder entscheide im Duell. Ohne Konto.",
        descriptionWithNames:
          "{title} — Tierlist mit {n} Karten. Darunter: {names}. Ordne sie von S bis D oder entscheide im Duell. Ohne Konto.",
      },
      hasTierList: {
        title: "{title}: ordne sie auf deine Art",
        titleShort: "{title}",
        description:
          "{title}, {n} Karten. Ordne sie von S bis D oder entscheide im Duell. Ohne Konto.",
        descriptionWithNames:
          "{title}, {n} Karten. Darunter: {names}. Ordne sie von S bis D oder entscheide im Duell. Ohne Konto.",
      },
    },
    comma: ", ",
  },
  es: {
    about: {
      title: "Acerca de TierYourLife: web y app de tier lists",
      description:
        "Qué es TierYourLife, de dónde vienen las imágenes y los datos y cómo eliminar tu cuenta.",
    },
    section: {
      title: "{section}: tier lists para hacer",
      description:
        "{section}: tier lists ya hechas, {n} en total. Elige una y clasifica las tarjetas de S a D o decide en duelos. Sin cuenta.",
      descriptionOne:
        "{section}: tier lists ya hechas. Elige una y clasifica las tarjetas de S a D o decide en duelos. Sin cuenta.",
      titleNames: { other: "Banderas, países y más", people: "Personas famosas" },
    },
    topic: {
      title: "{topic}: tier lists para hacer",
      description:
        "{topic} ({section}): tier lists ya hechas, {n} en total. Elige una y clasifica las tarjetas de S a D o decide en duelos. Sin cuenta.",
      descriptionShort:
        "{topic}: tier lists ya hechas, {n} en total. Elige una y clasifica las tarjetas de S a D o decide en duelos. Sin cuenta.",
      descriptionOne:
        "{topic} ({section}): tier lists ya hechas. Elige una y clasifica las tarjetas de S a D o decide en duelos. Sin cuenta.",
    },
    list: {
      plain: {
        title: "{title}: haz tu tier list",
        titleShort: "{title}: tier list",
        description:
          "{title}: tier list de {n} tarjetas. Clasifícalas de S a D o decide en duelos. Sin cuenta.",
        descriptionWithNames:
          "{title}: tier list de {n} tarjetas. Entre ellas: {names}. Clasifícalas de S a D o decide en duelos. Sin cuenta.",
      },
      question: {
        title: "{title} Tier list",
        titleShort: "{title}",
        description:
          "{title} Tier list de {n} tarjetas. Clasifícalas de S a D o decide en duelos. Sin cuenta.",
        descriptionWithNames:
          "{title} Tier list de {n} tarjetas. Entre ellas: {names}. Clasifícalas de S a D o decide en duelos. Sin cuenta.",
      },
      titleHasColon: {
        title: "{title} — haz tu tier list",
        titleShort: "{title} — tier list",
        description:
          "{title} — tier list de {n} tarjetas. Clasifícalas de S a D o decide en duelos. Sin cuenta.",
        descriptionWithNames:
          "{title} — tier list de {n} tarjetas. Entre ellas: {names}. Clasifícalas de S a D o decide en duelos. Sin cuenta.",
      },
      hasTierList: {
        title: "{title}: clasifícala a tu manera",
        titleShort: "{title}",
        description: "{title}, {n} tarjetas. Clasifícalas de S a D o decide en duelos. Sin cuenta.",
        descriptionWithNames:
          "{title}, {n} tarjetas. Entre ellas: {names}. Clasifícalas de S a D o decide en duelos. Sin cuenta.",
      },
    },
    comma: ", ",
  },
  fr: {
    about: {
      title: "À propos de TierYourLife, site et appli de tier lists",
      description:
        "Ce qu’est TierYourLife, d’où viennent les images et les informations, et comment supprimer votre compte.",
    },
    section: {
      title: "{section} : tier lists à faire",
      description:
        "{section} : tier lists toutes prêtes, {n} au total. Choisissez-en une et classez les cartes de S à D ou tranchez en duels. Sans compte.",
      descriptionOne:
        "{section} : tier lists toutes prêtes. Choisissez-en une et classez les cartes de S à D ou tranchez en duels. Sans compte.",
      titleNames: { other: "Drapeaux, pays et autres", people: "Personnalités" },
    },
    topic: {
      title: "{topic} : tier lists à faire",
      description:
        "{topic} ({section}) : tier lists toutes prêtes, {n} au total. Choisissez-en une et classez les cartes de S à D ou tranchez en duels. Sans compte.",
      descriptionShort:
        "{topic} : tier lists toutes prêtes, {n} au total. Choisissez-en une et classez les cartes de S à D ou tranchez en duels. Sans compte.",
      descriptionOne:
        "{topic} ({section}) : tier lists toutes prêtes. Choisissez-en une et classez les cartes de S à D ou tranchez en duels. Sans compte.",
    },
    list: {
      plain: {
        title: "{title} : faire une tier list",
        titleShort: "{title} : tier list",
        description:
          "{title} : tier list de {n} cartes. Classez-les de S à D ou tranchez en duels. Sans compte.",
        descriptionWithNames:
          "{title} : tier list de {n} cartes. Parmi elles : {names}. Classez-les de S à D ou tranchez en duels. Sans compte.",
      },
      question: {
        title: "{title} Tier list",
        titleShort: "{title}",
        description:
          "{title} Tier list de {n} cartes. Classez-les de S à D ou tranchez en duels. Sans compte.",
        descriptionWithNames:
          "{title} Tier list de {n} cartes. Parmi elles : {names}. Classez-les de S à D ou tranchez en duels. Sans compte.",
      },
      titleHasColon: {
        title: "{title} — faire une tier list",
        titleShort: "{title} — tier list",
        description:
          "{title} — tier list de {n} cartes. Classez-les de S à D ou tranchez en duels. Sans compte.",
        descriptionWithNames:
          "{title} — tier list de {n} cartes. Parmi elles : {names}. Classez-les de S à D ou tranchez en duels. Sans compte.",
      },
      hasTierList: {
        title: "{title} : à classer à votre façon",
        titleShort: "{title}",
        description: "{title}, {n} cartes. Classez-les de S à D ou tranchez en duels. Sans compte.",
        descriptionWithNames:
          "{title}, {n} cartes. Parmi elles : {names}. Classez-les de S à D ou tranchez en duels. Sans compte.",
      },
    },
    comma: ", ",
  },
  ja: {
    about: {
      title: "TierYourLifeについて：Tier表のサイトとアプリ",
      description: "TierYourLifeとは何か、画像や情報の出典、アカウントの削除方法をご案内します。",
    },
    section: {
      title: "{section}のTier表",
      description:
        "{section}のティア表、全{n}件。好きなリストを選んで、カードをSからDに並べるか、対戦で決めましょう。アカウント不要。",
      descriptionOne:
        "{section}のティア表。好きなリストを選んで、カードをSからDに並べるか、対戦で決めましょう。アカウント不要。",
      titleNames: { other: "国旗、国、その他", people: "有名人" },
    },
    topic: {
      title: "{topic}のTier表",
      description:
        "{topic}（{section}）のティア表、全{n}件。好きなリストを選んで、カードをSからDに並べるか、対戦で決めましょう。アカウント不要。",
      descriptionShort:
        "{topic}のティア表、全{n}件。好きなリストを選んで、カードをSからDに並べるか、対戦で決めましょう。アカウント不要。",
      descriptionOne:
        "{topic}（{section}）のティア表。好きなリストを選んで、カードをSからDに並べるか、対戦で決めましょう。アカウント不要。",
    },
    list: {
      plain: {
        title: "{title}のTier表を作成",
        titleShort: "{title}のTier表",
        description:
          "{title}のティア表、カード{n}枚。SからDに並べるか、対戦で決めましょう。アカウント不要。",
        descriptionWithNames:
          "{title}のティア表、カード{n}枚。{names}など。SからDに並べるか、対戦で決めましょう。アカウント不要。",
      },
      question: {
        title: "{title} Tier表",
        titleShort: "{title}",
        description:
          "{title} ティア表、カード{n}枚。SからDに並べるか、対戦で決めましょう。アカウント不要。",
        descriptionWithNames:
          "{title} ティア表、カード{n}枚。{names}など。SからDに並べるか、対戦で決めましょう。アカウント不要。",
      },
      titleHasColon: {
        title: "{title}のTier表を作成",
        titleShort: "{title}のTier表",
        description:
          "{title}のティア表、カード{n}枚。SからDに並べるか、対戦で決めましょう。アカウント不要。",
        descriptionWithNames:
          "{title}のティア表、カード{n}枚。{names}など。SからDに並べるか、対戦で決めましょう。アカウント不要。",
      },
      hasTierList: {
        title: "{title}：自分流に並べる",
        titleShort: "{title}",
        description: "{title}、カード{n}枚。SからDに並べるか、対戦で決めましょう。アカウント不要。",
        descriptionWithNames:
          "{title}、カード{n}枚。{names}など。SからDに並べるか、対戦で決めましょう。アカウント不要。",
      },
    },
    comma: "、",
  },
  pl: {
    about: {
      title: "O TierYourLife: strona i aplikacja do tier list",
      description:
        "Czym jest TierYourLife, skąd pochodzą obrazy i informacje oraz jak usunąć konto.",
    },
    section: {
      title: "{section}: gotowe tier listy",
      description:
        "{section}: gotowe tier listy, łącznie {n}. Wybierz jedną i ułóż karty od S do D albo porównaj w pojedynkach. Bez konta.",
      descriptionOne:
        "{section}: gotowe tier listy. Wybierz jedną i ułóż karty od S do D albo porównaj w pojedynkach. Bez konta.",
      titleNames: { other: "Flagi, kraje i inne", people: "Znani ludzie" },
    },
    topic: {
      title: "{topic}: gotowe tier listy",
      description:
        "{topic} ({section}): gotowe tier listy, łącznie {n}. Wybierz jedną i ułóż karty od S do D albo porównaj w pojedynkach. Bez konta.",
      descriptionShort:
        "{topic}: gotowe tier listy, łącznie {n}. Wybierz jedną i ułóż karty od S do D albo porównaj w pojedynkach. Bez konta.",
      descriptionOne:
        "{topic} ({section}): gotowe tier listy. Wybierz jedną i ułóż karty od S do D albo porównaj w pojedynkach. Bez konta.",
    },
    list: {
      plain: {
        title: "{title}: ułóż tier listę",
        titleShort: "{title}: tier lista",
        description:
          "{title}: tier lista, liczba kart: {n}. Ułóż je od S do D albo porównaj w pojedynkach. Bez konta.",
        descriptionWithNames:
          "{title}: tier lista, liczba kart: {n}. Wśród nich: {names}. Ułóż je od S do D albo porównaj w pojedynkach. Bez konta.",
      },
      question: {
        title: "{title} Tier lista",
        titleShort: "{title}",
        description:
          "{title} Tier lista, liczba kart: {n}. Ułóż je od S do D albo porównaj w pojedynkach. Bez konta.",
        descriptionWithNames:
          "{title} Tier lista, liczba kart: {n}. Wśród nich: {names}. Ułóż je od S do D albo porównaj w pojedynkach. Bez konta.",
      },
      titleHasColon: {
        title: "{title} — ułóż tier listę",
        titleShort: "{title} — tier lista",
        description:
          "{title} — tier lista, liczba kart: {n}. Ułóż je od S do D albo porównaj w pojedynkach. Bez konta.",
        descriptionWithNames:
          "{title} — tier lista, liczba kart: {n}. Wśród nich: {names}. Ułóż je od S do D albo porównaj w pojedynkach. Bez konta.",
      },
      hasTierList: {
        title: "{title}: ułóż po swojemu",
        titleShort: "{title}",
        description:
          "{title}, liczba kart: {n}. Ułóż je od S do D albo porównaj w pojedynkach. Bez konta.",
        descriptionWithNames:
          "{title}, liczba kart: {n}. Wśród nich: {names}. Ułóż je od S do D albo porównaj w pojedynkach. Bez konta.",
      },
    },
    comma: ", ",
  },
  "pt-BR": {
    about: {
      title: "Sobre o TierYourLife: site e app de tier lists",
      description:
        "O que é o TierYourLife, de onde vêm as imagens e as informações e como excluir sua conta.",
    },
    section: {
      title: "{section}: tier lists para fazer",
      description:
        "{section}: tier lists prontas, {n} no total. Escolha uma e classifique os cartões de S a D ou decida em duelos. Sem conta.",
      descriptionOne:
        "{section}: tier lists prontas. Escolha uma e classifique os cartões de S a D ou decida em duelos. Sem conta.",
      titleNames: { other: "Bandeiras, países e mais", people: "Pessoas famosas" },
    },
    topic: {
      title: "{topic}: tier lists para fazer",
      description:
        "{topic} ({section}): tier lists prontas, {n} no total. Escolha uma e classifique os cartões de S a D ou decida em duelos. Sem conta.",
      descriptionShort:
        "{topic}: tier lists prontas, {n} no total. Escolha uma e classifique os cartões de S a D ou decida em duelos. Sem conta.",
      descriptionOne:
        "{topic} ({section}): tier lists prontas. Escolha uma e classifique os cartões de S a D ou decida em duelos. Sem conta.",
    },
    list: {
      plain: {
        title: "{title}: faça sua tier list",
        titleShort: "{title}: tier list",
        description:
          "{title}: tier list com {n} cartões. Classifique de S a D ou decida em duelos. Sem conta.",
        descriptionWithNames:
          "{title}: tier list com {n} cartões. Entre eles: {names}. Classifique de S a D ou decida em duelos. Sem conta.",
      },
      question: {
        title: "{title} Tier list",
        titleShort: "{title}",
        description:
          "{title} Tier list com {n} cartões. Classifique de S a D ou decida em duelos. Sem conta.",
        descriptionWithNames:
          "{title} Tier list com {n} cartões. Entre eles: {names}. Classifique de S a D ou decida em duelos. Sem conta.",
      },
      titleHasColon: {
        title: "{title} — faça sua tier list",
        titleShort: "{title} — tier list",
        description:
          "{title} — tier list com {n} cartões. Classifique de S a D ou decida em duelos. Sem conta.",
        descriptionWithNames:
          "{title} — tier list com {n} cartões. Entre eles: {names}. Classifique de S a D ou decida em duelos. Sem conta.",
      },
      hasTierList: {
        title: "{title}: classifique do seu jeito",
        titleShort: "{title}",
        description: "{title}, {n} cartões. Classifique de S a D ou decida em duelos. Sem conta.",
        descriptionWithNames:
          "{title}, {n} cartões. Entre eles: {names}. Classifique de S a D ou decida em duelos. Sem conta.",
      },
    },
    comma: ", ",
  },
  tr: {
    about: {
      title: "TierYourLife hakkında: tier list sitesi ve uygulaması",
      description:
        "TierYourLife nedir, görseller ve bilgiler nereden gelir, hesabınızı nasıl silersiniz.",
    },
    section: {
      title: "{section}: hazır tier listeleri",
      description:
        "{section}: hazır tier listeleri, toplam {n}. Birini seçin ve kartları S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
      descriptionOne:
        "{section}: hazır tier listeleri. Birini seçin ve kartları S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
      titleNames: { other: "Bayraklar, ülkeler ve dahası", people: "Ünlü kişiler" },
    },
    topic: {
      title: "{topic}: hazır tier listeleri",
      description:
        "{topic} ({section}): hazır tier listeleri, toplam {n}. Birini seçin ve kartları S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
      descriptionShort:
        "{topic}: hazır tier listeleri, toplam {n}. Birini seçin ve kartları S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
      descriptionOne:
        "{topic} ({section}): hazır tier listeleri. Birini seçin ve kartları S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
    },
    list: {
      plain: {
        title: "{title}: tier list oluştur",
        titleShort: "{title}: tier list",
        description:
          "{title}: {n} kartlık tier list. S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
        descriptionWithNames:
          "{title}: {n} kartlık tier list. Aralarında {names} var. S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
      },
      question: {
        title: "{title} Tier list",
        titleShort: "{title}",
        description:
          "{title} {n} kartlık tier list. S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
        descriptionWithNames:
          "{title} {n} kartlık tier list. Aralarında {names} var. S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
      },
      titleHasColon: {
        title: "{title} — tier list oluştur",
        titleShort: "{title} — tier list",
        description:
          "{title} — {n} kartlık tier list. S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
        descriptionWithNames:
          "{title} — {n} kartlık tier list. Aralarında {names} var. S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
      },
      hasTierList: {
        title: "{title}: kendinize göre sıralayın",
        titleShort: "{title}",
        description:
          "{title}, {n} kart. S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
        descriptionWithNames:
          "{title}, {n} kart. Aralarında {names} var. S’den D’ye sıralayın ya da düelloda karar verin. Hesap gerekmez.",
      },
    },
    comma: ", ",
  },
  ar: {
    about: {
      title: "حول TierYourLife: موقع وتطبيق تير ليست",
      description: "ما هو TierYourLife، ومن أين تأتي الصور والمعلومات، وكيف تحذف حسابك.",
    },
    section: {
      title: "{section}: تير ليست جاهزة",
      description:
        "{section}: قوائم تير ليست جاهزة، العدد: {n}. اختر واحدة ورتّب البطاقات من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
      descriptionOne:
        "{section}: قوائم تير ليست جاهزة. اختر واحدة ورتّب البطاقات من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
      titleNames: { other: "أعلام ودول وغيرها", people: "مشاهير" },
    },
    topic: {
      title: "{topic}: تير ليست جاهزة",
      description:
        "{topic} ({section}): قوائم تير ليست جاهزة، العدد: {n}. اختر واحدة ورتّب البطاقات من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
      descriptionShort:
        "{topic}: قوائم تير ليست جاهزة، العدد: {n}. اختر واحدة ورتّب البطاقات من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
      descriptionOne:
        "{topic} ({section}): قوائم تير ليست جاهزة. اختر واحدة ورتّب البطاقات من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
    },
    list: {
      plain: {
        title: "{title}: اصنع تير ليست",
        titleShort: "{title}: تير ليست",
        description:
          "{title}: تير ليست، عدد البطاقات: {n}. رتّبها من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
        descriptionWithNames:
          "{title}: تير ليست، عدد البطاقات: {n}. من بينها: {names}. رتّبها من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
      },
      question: {
        title: "{title} تير ليست",
        titleShort: "{title}",
        description:
          "{title} تير ليست، عدد البطاقات: {n}. رتّبها من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
        descriptionWithNames:
          "{title} تير ليست، عدد البطاقات: {n}. من بينها: {names}. رتّبها من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
      },
      titleHasColon: {
        title: "{title} — اصنع تير ليست",
        titleShort: "{title} — تير ليست",
        description:
          "{title} — تير ليست، عدد البطاقات: {n}. رتّبها من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
        descriptionWithNames:
          "{title} — تير ليست، عدد البطاقات: {n}. من بينها: {names}. رتّبها من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
      },
      hasTierList: {
        title: "{title}: رتّبها على طريقتك",
        titleShort: "{title}",
        description:
          "{title}، عدد البطاقات: {n}. رتّبها من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
        descriptionWithNames:
          "{title}، عدد البطاقات: {n}. من بينها: {names}. رتّبها من S إلى D أو احسم الأمر بالمواجهات. دون حساب.",
      },
    },
    comma: "، ",
  },
};

/** English for a language the site does not speak. */
export const searchWordsFor = (locale: string): SearchWords => WORDS[locale] ?? WORDS.en!;

/**
 * A house list by the words it is looked for, by its id: in the title and the
 * description only. Its own name stays on the page, in chats and in its data.
 */
const LISTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  zFO1HnaOZV6cfbJhpU0A: {
    en: "MCU movies",
    es: "Películas de Marvel (UCM)",
    "pt-BR": "Filmes da Marvel (MCU)",
    ru: "Фильмы Марвел (MCU)",
    uk: "Фільми Marvel (MCU)",
  },
  gHkGIlSU3XEOtuF19pk9: {
    en: "Popular anime",
    es: "Animes populares",
    "pt-BR": "Animes populares",
    ru: "Популярные аниме",
    uk: "Популярні аніме",
  },
  dASUJSZvXBH3RnsV3kr1: {
    en: "Video games",
    es: "Videojuegos",
    "pt-BR": "Jogos famosos",
    ru: "Игры",
    uk: "Ігри",
  },
  U2agP2mKlTwD2H1srEMI: {
    en: "Movies",
    es: "Películas",
    "pt-BR": "Filmes",
    ru: "Фильмы",
    uk: "Фільми",
  },
  "59cnp3rZO9KWsViz4Xpj": {
    en: "World food",
    es: "Comidas del mundo",
    "pt-BR": "Comidas do mundo",
    ru: "Еда разных стран",
    uk: "Їжа різних країн",
  },
  "12m8mYjxl5AWwNpWTu4W": {
    en: "Fruits",
    es: "Frutas",
    "pt-BR": "Frutas",
    ru: "Фрукты",
    uk: "Фрукти",
  },
  qDJplEAY98Waa8I5om0S: {
    en: "TV shows",
    es: "Series",
    "pt-BR": "Séries",
    ru: "Сериалы",
    uk: "Серіали",
  },
  "6vUIgXWxjkldcBcECPdD": {
    en: "Horror movies",
    es: "Películas de terror",
    "pt-BR": "Filmes de terror",
    ru: "Фильмы ужасов",
    uk: "Фільми жахів",
  },
  "6Qp9NikBtk10bBPBGfHF": {
    en: "Pixar movies",
    es: "Películas de Pixar",
    "pt-BR": "Filmes da Pixar",
    ru: "Мультфильмы Pixar",
    uk: "Мультфільми Pixar",
  },
  ByUyTnPrZtAlETF2HRNm: {
    en: "Football players",
    es: "Jugadores de fútbol",
    "pt-BR": "Jogadores de futebol",
    ru: "Футболисты",
    uk: "Футболісти",
  },
  pIdYmFv6iG7g3sBOtHQw: {
    en: "NBA players",
    es: "Jugadores de la NBA",
    "pt-BR": "Jogadores da NBA",
    ru: "Игроки НБА",
    uk: "Гравці НБА",
  },
  v5Hp6tWl1TY0JLjGAeum: {
    en: "Rappers",
    es: "Raperos",
    "pt-BR": "Rappers",
    ru: "Рэперы",
    uk: "Репери",
  },
  ucLZS58PckrC8MAtNcEf: {
    en: "Country flags",
    es: "Banderas del mundo",
    "pt-BR": "Bandeiras de países",
    ru: "Флаги стран",
    uk: "Прапори країн",
  },
  p1fPGC8cOfrSy9Ds9GF8: {
    es: "Animales a los que les ganaría",
    "pt-BR": "Animais que eu sairia no soco",
    ru: "Животные 1 на 1",
    uk: "Тварини 1 на 1",
  },
  AwSNLDu3wX5xIqPZdKkn: {
    en: "Anime openings",
    es: "Openings de anime",
    "pt-BR": "Aberturas de animes",
    ru: "Опенинги аниме",
    uk: "Опенінги аніме",
  },
  LJQKKJxk8o8qW5mNBNG8: {
    en: "Electric cars",
    es: "Coches eléctricos",
    "pt-BR": "Carros elétricos",
    ru: "Электромобили",
    uk: "Електромобілі",
  },
  GdkIrqsimJHgTdNWwqwf: {
    en: "US presidents",
    es: "Presidentes de EE. UU.",
    "pt-BR": "Presidentes dos EUA",
    ru: "Президенты США",
    uk: "Президенти США",
  },
  lKnk2iUzQeElpBHMC2vc: {
    en: "Mario games",
    es: "Juegos de Mario",
    "pt-BR": "Jogos do Mario",
    ru: "Игры про Марио",
    uk: "Ігри про Маріо",
  },
  xx4VpkmMaobFIxeO6wLX: {
    en: "Food",
    es: "Comida",
    "pt-BR": "Comidas",
    ru: "Еда",
    uk: "Їжа",
  },
  "4tSqFFkgdbhd7D5BYS4j": {
    en: "Breakfast",
    es: "Desayunos",
    "pt-BR": "Café da manhã",
    ru: "Завтраки",
    uk: "Сніданки",
  },
  m0GHYirVQ5tjaU4kAnNd: {
    en: "Fast food",
    es: "Comida rápida",
    "pt-BR": "Fast food",
    ru: "Фастфуд",
    uk: "Фастфуд",
  },
  h9fMXtQMunEyoHvb7qHs: {
    es: "Materias escolares",
  },
  CBZCYfBw0eEKtgaZGBHb: {
    es: "Marcas de autos",
    ru: "Марки машин",
    uk: "Марки машин",
  },
  kfpkrv2VVEgIXGoQKdSg: {
    en: "Disney movies",
    es: "Películas de Disney",
    "pt-BR": "Filmes da Disney",
    uk: "Мультфільми Disney",
  },
  VRthNdO1tiSK9JrPefRx: {
    en: "Mexican food",
    es: "Comida mexicana",
    "pt-BR": "Comida mexicana",
    ru: "Мексиканская еда",
    uk: "Мексиканська їжа",
  },
  r7t4U3ryPaqfoUtIbp73: {
    en: "Brazilian food",
    es: "Comida brasileña",
    "pt-BR": "Comidas brasileiras",
    ru: "Бразильская еда",
    uk: "Бразильська їжа",
  },
  NciMPqkP4WRRhgybqOnH: {
    en: "Ukrainian food",
    es: "Comida ucraniana",
    "pt-BR": "Comida ucraniana",
    ru: "Украинская еда",
  },
  D4DBAczPNIytrPGM23lu: {
    en: "Russian food",
    es: "Comida rusa",
    "pt-BR": "Comida russa",
    ru: "Русская еда",
    uk: "Російська їжа",
  },
  sBZL7KUqZTfW6wlzPacC: {
    en: "Polish food",
    es: "Comida polaca",
    "pt-BR": "Comida polonesa",
    ru: "Польская еда",
    uk: "Польська їжа",
  },
  FYabAU1Ea3iaizo0k4ZE: {
    en: "Turkish street food",
    es: "Comida callejera turca",
    "pt-BR": "Comida de rua turca",
    ru: "Турецкая уличная еда",
    uk: "Турецька вулична їжа",
  },
  CWcZkvvpvfHxN7nlZCuv: {
    en: "Street food",
    es: "Comida callejera",
    "pt-BR": "Comida de rua",
    ru: "Уличная еда",
    uk: "Вулична їжа",
  },
  f1CtplH8T4f1L2AmO1Ez: {
    en: "French cheeses",
    es: "Quesos franceses",
    "pt-BR": "Queijos franceses",
    ru: "Французские сыры",
    uk: "Французькі сири",
  },
  S1N4nHE1q1lVxygBBX6A: {
    en: "Soups",
    es: "Sopas",
    "pt-BR": "Sopas",
    ru: "Супы",
    uk: "Супи",
  },
  r3RVbrOu5muHg5Ug3LYR: {
    en: "Bread",
    es: "Panes",
    "pt-BR": "Pães",
    ru: "Хлеб",
    uk: "Хліб",
  },
};

export const listSoughtAs = (id: string, locale: string, own: string): string =>
  (Object.hasOwn(LISTS, id) ? LISTS[id]![locale] : undefined) ?? own;
