/**
 * What a search engine is told of the pages it may show (audit WB30): the
 * words of each page's title and description, in the page's language, with
 * what people look for there ("tier list", "тир-лист"), by Marketing's look at
 * the searches of 25.12.2026. Pure words: searchEngines.ts puts them together.
 */

export interface TitleAndDescription {
  title: string;
  description: string;
}

export interface SearchWords {
  /**
   * A section's or a topic's page: its `{name}`, and `{lists}`, the first of
   * its house lists by name.
   */
  place: TitleAndDescription;
  list: {
    /** The title, `{title}` being the list's; */
    title: string;
    /** the title of a list whose own ends with a question mark; */
    question: string;
    /** and the one for a list whose own is too long for either. */
    short: string;
    /** The description's beginning, with `{cards}`, "22 cards"; */
    start: string;
    startQuestion: string;
    /** its middle, `{names}` being the first cards; */
    names: string;
    /** and its end. */
    end: string;
  };
  about: TitleAndDescription;
  /** Between two names in a row. */
  comma: string;
  /** Between two sentences. */
  space: string;
}

const WORDS: Readonly<Record<string, SearchWords>> = {
  en: {
    place: {
      title: "{name}: tier lists to rank",
      description: "Ready tier lists: {lists} and more. Pick one and rank it your way from S to D.",
    },
    list: {
      title: "{title} tier list maker",
      question: "{title} Tier list",
      short: "{title}: tier list",
      start: "{title}: tier list, {cards}.",
      startQuestion: "{title} Tier list, {cards}.",
      names: "{names} and more.",
      end: "Rank from S to D or settle it in duels, then share your result.",
    },
    about: {
      title: "About TierYourLife",
      description:
        "What TierYourLife is, whose data and pictures it shows, and where your own data is dealt with.",
    },
    comma: ", ",
    space: " ",
  },
  es: {
    place: {
      title: "{name}: tier lists para hacer",
      description:
        "Tier lists ya hechas: {lists} y más. Elige una y clasifícala a tu manera, de S a D.",
    },
    list: {
      title: "{title}: haz tu tier list",
      question: "{title} Tier list",
      short: "{title}: tier list",
      start: "{title}: tier list, {cards}.",
      startQuestion: "{title} Tier list, {cards}.",
      names: "{names} y más.",
      end: "Clasifica de S a D o decide en duelos y comparte el resultado.",
    },
    about: {
      title: "Acerca de TierYourLife",
      description:
        "Qué es TierYourLife, de dónde vienen sus datos e imágenes y dónde gestionar tus propios datos.",
    },
    comma: ", ",
    space: " ",
  },
  "pt-BR": {
    place: {
      title: "{name}: tier lists para fazer",
      description:
        "Tier lists prontas: {lists} e mais. Escolha uma e classifique do seu jeito, de S a D.",
    },
    list: {
      title: "{title}: faça sua tier list",
      question: "{title} Tier list",
      short: "{title}: tier list",
      start: "{title}: tier list, {cards}.",
      startQuestion: "{title} Tier list, {cards}.",
      names: "{names} e mais.",
      end: "Classifique de S a D ou decida em duelos e compartilhe o resultado.",
    },
    about: {
      title: "Sobre o TierYourLife",
      description:
        "O que é o TierYourLife, de onde vêm os dados e as imagens e onde cuidar dos seus próprios dados.",
    },
    comma: ", ",
    space: " ",
  },
  ru: {
    place: {
      title: "{name}: тир-листы, которые можно пройти",
      description:
        "Готовые тирлисты: {lists} и другие. Выберите любой и разложите по-своему, от S до D.",
    },
    list: {
      title: "{title}: составить тир-лист",
      question: "{title} Тир-лист",
      short: "{title}: тир-лист",
      start: "{title}: тирлист, {cards}.",
      startQuestion: "{title} Тирлист, {cards}.",
      names: "{names} и другие.",
      end: "Разложите от S до D или решите в дуэлях и поделитесь результатом.",
    },
    about: {
      title: "О сайте TierYourLife",
      description:
        "Что такое TierYourLife, откуда берутся данные и картинки и где управлять своими данными.",
    },
    comma: ", ",
    space: " ",
  },
  uk: {
    place: {
      title: "{name}: tier lists, які можна пройти",
      description:
        "Готові тірлісти: {lists} та інші. Оберіть будь-який і розкладіть по-своєму, від S до D.",
    },
    list: {
      title: "{title}: скласти tier list",
      question: "{title} Tier list",
      short: "{title}: tier list",
      start: "{title}: тірліст, {cards}.",
      startQuestion: "{title} Тірліст, {cards}.",
      names: "{names} та інші.",
      end: "Розкладіть від S до D або вирішіть у дуелях і поділіться результатом.",
    },
    about: {
      title: "Про сайт TierYourLife",
      description:
        "Що таке TierYourLife, звідки беруться дані й картинки та де керувати своїми даними.",
    },
    comma: ", ",
    space: " ",
  },
  de: {
    place: {
      title: "{name}: Tier Lists zum Einordnen",
      description:
        "Fertige Tierlists: {lists} und mehr. Such dir eine aus und ordne sie auf deine Art von S bis D.",
    },
    list: {
      title: "{title}: Tier List erstellen",
      question: "{title} Tier List",
      short: "{title}: Tier List",
      start: "{title}: Tierlist, {cards}.",
      startQuestion: "{title} Tierlist, {cards}.",
      names: "{names} und mehr.",
      end: "Ordne von S bis D oder entscheide im Duell und teile das Ergebnis.",
    },
    about: {
      title: "Über TierYourLife",
      description:
        "Was TierYourLife ist, woher Daten und Bilder kommen und wo du deine eigenen Daten verwaltest.",
    },
    comma: ", ",
    space: " ",
  },
  fr: {
    place: {
      title: "{name} : tier lists à faire",
      description:
        "Tier lists prêtes : {lists} et d’autres. Choisissez-en une et classez-la à votre façon, de S à D.",
    },
    list: {
      title: "{title} : faire une tier list",
      question: "{title} Tier list",
      short: "{title} : tier list",
      start: "{title} : tier list, {cards}.",
      startQuestion: "{title} Tier list, {cards}.",
      names: "{names} et d’autres.",
      end: "Classez de S à D ou tranchez en duels, puis partagez le résultat.",
    },
    about: {
      title: "À propos de TierYourLife",
      description:
        "Ce qu’est TierYourLife, d’où viennent ses données et ses images, et où gérer vos propres données.",
    },
    comma: ", ",
    space: " ",
  },
  ja: {
    place: {
      title: "{name}のTier表",
      description:
        "すぐ使えるティア表：{lists}など。好きなリストを選んで、SからDまで自分の順に並べよう。",
    },
    list: {
      title: "{title}のTier表を作成",
      question: "{title} Tier表",
      short: "{title} Tier表",
      start: "{title}のティア表、{cards}。",
      startQuestion: "{title} ティア表、{cards}。",
      names: "{names}など。",
      end: "SからDに並べるか対決で決めて、結果を共有しよう。",
    },
    about: {
      title: "TierYourLifeについて",
      description: "TierYourLifeとは何か、データと画像の出典、自分のデータの管理について。",
    },
    comma: "、",
    space: "",
  },
  pl: {
    place: {
      title: "{name}: tier listy do ułożenia",
      description:
        "Gotowe tier listy: {lists} i inne. Wybierz jedną i ułóż ją po swojemu, od S do D.",
    },
    list: {
      title: "{title}: ułóż tier listę",
      question: "{title} Tier lista",
      short: "{title}: tier lista",
      start: "{title}: tier lista, {cards}.",
      startQuestion: "{title} Tier lista, {cards}.",
      names: "{names} i inne.",
      end: "Układaj od S do D albo rozstrzygaj w pojedynkach i udostępnij wynik.",
    },
    about: {
      title: "O TierYourLife",
      description:
        "Czym jest TierYourLife, skąd pochodzą dane i obrazy oraz gdzie zarządzać swoimi danymi.",
    },
    comma: ", ",
    space: " ",
  },
  tr: {
    place: {
      title: "{name}: hazır tier listler",
      description:
        "Hazır tier listler: {lists} ve daha fazlası. Birini seçin ve S’den D’ye kendinize göre sıralayın.",
    },
    list: {
      title: "{title}: tier list oluştur",
      question: "{title} Tier list",
      short: "{title}: tier list",
      start: "{title}: tier list, {cards}.",
      startQuestion: "{title} Tier list, {cards}.",
      names: "{names} ve daha fazlası.",
      end: "S’den D’ye sıralayın ya da düelloda karar verin, sonucu paylaşın.",
    },
    about: {
      title: "TierYourLife hakkında",
      description:
        "TierYourLife nedir, verileri ve görselleri nereden gelir, kendi verilerinizi nereden yönetirsiniz.",
    },
    comma: ", ",
    space: " ",
  },
  ar: {
    place: {
      title: "{name}: تير ليست جاهزة للترتيب",
      description:
        "قوائم تير ليست جاهزة: {lists} وغيرها. اختر واحدة ورتّبها على طريقتك من S إلى D.",
    },
    list: {
      title: "{title}: اصنع تير ليست",
      question: "{title} تير ليست",
      short: "{title}: تير ليست",
      start: "{title}: تير ليست، {cards}.",
      startQuestion: "{title} تير ليست، {cards}.",
      names: "{names} وغيرها.",
      end: "رتّب من S إلى D أو احسم بالمواجهات، ثم شارك النتيجة.",
    },
    about: {
      title: "عن TierYourLife",
      description: "ما هو TierYourLife، ومصدر بياناته وصوره، وأين تدير بياناتك الخاصة.",
    },
    comma: "، ",
    space: " ",
  },
};

/** English for a language the site does not speak. */
export const searchWordsFor = (locale: string): SearchWords => WORDS[locale] ?? WORDS.en!;

type Named = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** A section by the words it is looked for, where its own name says too little. */
const SECTIONS: Named = {
  other: {
    en: "Flags, countries and more",
    es: "Banderas, países y más",
    "pt-BR": "Bandeiras, países e mais",
    ru: "Флаги, страны и другое",
    uk: "Прапори, країни та інше",
  },
  people: {
    en: "Famous people",
    es: "Personajes famosos",
    "pt-BR": "Pessoas famosas",
    ru: "Известные люди",
    uk: "Відомі люди",
  },
};

/**
 * A house list by the words it is looked for, by its id: in the title and the
 * description only. Its own name stays on the page, in chats and in its data.
 */
const LISTS: Named = {
  // Every MCU film
  zFO1HnaOZV6cfbJhpU0A: {
    en: "MCU movies",
    es: "Películas de Marvel (UCM)",
    "pt-BR": "Filmes da Marvel (MCU)",
    ru: "Фильмы Марвел (MCU)",
    uk: "Фільми Marvel (MCU)",
  },
  // Best Anime of All Time
  gHkGIlSU3XEOtuF19pk9: {
    en: "Best anime",
    es: "Mejores animes",
    "pt-BR": "Melhores animes",
    ru: "Лучшие аниме",
    uk: "Найкращі аніме",
  },
  // Greatest Video Games of All Time
  dASUJSZvXBH3RnsV3kr1: {
    en: "Video games",
    es: "Videojuegos",
    "pt-BR": "Jogos famosos",
    ru: "Игры",
    uk: "Ігри",
  },
  // Popular films
  U2agP2mKlTwD2H1srEMI: {
    en: "Movies",
    es: "Películas",
    "pt-BR": "Filmes",
    ru: "Фильмы",
    uk: "Фільми",
  },
  // World dishes
  "59cnp3rZO9KWsViz4Xpj": {
    en: "World food",
    es: "Comidas del mundo",
    "pt-BR": "Comidas do mundo",
    ru: "Еда мира",
    uk: "Їжа світу",
  },
  // Best Fruits
  "12m8mYjxl5AWwNpWTu4W": {
    en: "Fruits",
    es: "Frutas",
    "pt-BR": "Frutas",
    ru: "Фрукты",
    uk: "Фрукти",
  },
  // Best TV Series of All Time
  qDJplEAY98Waa8I5om0S: {
    en: "TV shows",
    es: "Series",
    "pt-BR": "Séries",
    ru: "Сериалы",
    uk: "Серіали",
  },
  // Best Horror Movies of All Time
  "6vUIgXWxjkldcBcECPdD": {
    en: "Horror movies",
    es: "Películas de terror",
    "pt-BR": "Filmes de terror",
    ru: "Фильмы ужасов",
    uk: "Фільми жахів",
  },
  // The Best Pixar Movies
  "6Qp9NikBtk10bBPBGfHF": {
    en: "Pixar movies",
    es: "Películas de Pixar",
    "pt-BR": "Filmes da Pixar",
    ru: "Мультфильмы Pixar",
    uk: "Мультфільми Pixar",
  },
  // Greatest footballers
  ByUyTnPrZtAlETF2HRNm: {
    en: "Football players",
    es: "Jugadores de fútbol",
    "pt-BR": "Jogadores de futebol",
    ru: "Футболисты",
    uk: "Футболісти",
  },
  // Greatest NBA players
  pIdYmFv6iG7g3sBOtHQw: {
    en: "NBA players",
    es: "Jugadores de la NBA",
    "pt-BR": "Jogadores da NBA",
    ru: "Игроки НБА",
    uk: "Гравці НБА",
  },
  // Greatest rappers
  v5Hp6tWl1TY0JLjGAeum: {
    en: "Rappers",
    es: "Raperos",
    "pt-BR": "Rappers",
    ru: "Рэперы",
    uk: "Репери",
  },
  // Flags of the world
  ucLZS58PckrC8MAtNcEf: {
    en: "Country flags",
    es: "Banderas del mundo",
    "pt-BR": "Bandeiras de países",
    ru: "Флаги стран",
    uk: "Прапори країн",
  },
  // Animals I Could Beat in a Fight
  p1fPGC8cOfrSy9Ds9GF8: {
    es: "Animales a los que les ganaría",
    "pt-BR": "Animais que eu sairia no soco",
    ru: "Животные 1 на 1",
    uk: "Тварини 1 на 1",
  },
  // Greatest anime openings
  AwSNLDu3wX5xIqPZdKkn: {
    en: "Anime openings",
    es: "Openings de anime",
    "pt-BR": "Aberturas de animes",
    ru: "Опенинги аниме",
    uk: "Опенінги аніме",
  },
  // Which electric car would you drive?
  LJQKKJxk8o8qW5mNBNG8: {
    en: "Electric cars",
    es: "Autos eléctricos",
    "pt-BR": "Carros elétricos",
    ru: "Электромобили",
    uk: "Електромобілі",
  },
  // Every US president
  GdkIrqsimJHgTdNWwqwf: {
    en: "US presidents",
    es: "Presidentes de EE. UU.",
    "pt-BR": "Presidentes dos EUA",
    ru: "Президенты США",
    uk: "Президенти США",
  },
  // Every Super Mario game
  lKnk2iUzQeElpBHMC2vc: {
    en: "Mario games",
    es: "Juegos de Mario",
    "pt-BR": "Jogos do Mario",
    ru: "Игры Mario",
    uk: "Ігри Mario",
  },
};

const soughtAs = (named: Named, id: string, locale: string, own: string): string =>
  (Object.hasOwn(named, id) ? named[id]![locale] : undefined) ?? own;

export const sectionSoughtAs = (id: string, locale: string, own: string): string =>
  soughtAs(SECTIONS, id, locale, own);

export const listSoughtAs = (id: string, locale: string, own: string): string =>
  soughtAs(LISTS, id, locale, own);
