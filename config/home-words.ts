/*
 * What the home page says in its own HTML, in each of the site's languages
 * (config/search-pages.ts): the words the app draws there and the sections in
 * the order the app shows them, the same from build to build, so a build asks
 * the live site nothing. Only the pages' HTML holds these: the app reads the
 * sections off the page it opened on (src/lib/homePaint.ts), and
 * tests/config/search-pages.test.ts holds the words to the dictionaries. The
 * lists under Popular are the app's own (src/lib/startLists.ts).
 */

type InEachLanguage = Readonly<Record<string, string>>;

export interface HomePaintWords {
  hero: string;
  sections: string;
  popular: string;
  popularNote: string;
  startLists: string;
}

export const HOME_PAINT_WORDS: Readonly<Record<string, HomePaintWords>> = {
  en: {
    hero: "Rank anything, or take someone else’s list and rank it your way.",
    sections: "Sections",
    popular: "Popular",
    popularNote: "Open one and start dragging. No account needed.",
    startLists: "Lists to start with",
  },
  uk: {
    hero: "Розкладайте що завгодно по рівнях або візьміть чужий список і розкладіть по‑своєму.",
    sections: "Розділи",
    popular: "Популярне",
    popularNote: "Відкрийте будь-який і починайте перетягувати. Акаунт не потрібен.",
    startLists: "З чого почати",
  },
  ru: {
    hero: "Раскладывайте что угодно по уровням или возьмите чужой список и разложите по-своему.",
    sections: "Разделы",
    popular: "Популярное",
    popularNote: "Откройте любой и начинайте перетаскивать. Аккаунт не нужен.",
    startLists: "С чего начать",
  },
  es: {
    hero: "Clasifica lo que quieras, o toma la lista de otra persona y ordénala a tu manera.",
    sections: "Secciones",
    popular: "Populares",
    popularNote: "Abre una y empieza a arrastrar. No hace falta cuenta.",
    startLists: "Para empezar",
  },
  "pt-BR": {
    hero: "Classifique o que quiser, ou pegue a lista de outra pessoa e organize do seu jeito.",
    sections: "Seções",
    popular: "Populares",
    popularNote: "Abra uma e comece a arrastar. Não precisa de conta.",
    startLists: "Para começar",
  },
  de: {
    hero: "Ordne alles ein, oder nimm die Liste von jemand anderem und ordne sie auf deine Art.",
    sections: "Rubriken",
    popular: "Beliebt",
    popularNote: "Öffne eine und fang an zu ziehen. Kein Konto nötig.",
    startLists: "Zum Loslegen",
  },
  fr: {
    hero: "Classez n’importe quoi, ou prenez la liste de quelqu’un d’autre et classez-la à votre façon.",
    sections: "Rubriques",
    popular: "Populaires",
    popularNote: "Ouvrez-en une et commencez à glisser. Aucun compte nécessaire.",
    startLists: "Pour commencer",
  },
  pl: {
    hero: "Oceniaj cokolwiek albo weź cudzą listę i ułóż ją po swojemu.",
    sections: "Działy",
    popular: "Popularne",
    popularNote: "Otwórz jedną i zacznij przeciągać. Konto nie jest potrzebne.",
    startLists: "Na początek",
  },
  tr: {
    hero: "Her şeyi sıralayın ya da başkasının listesini alıp kendinizce sıralayın.",
    sections: "Bölümler",
    popular: "Popüler",
    popularNote: "Birini açın ve sürüklemeye başlayın. Hesap gerekmez.",
    startLists: "Başlangıç için",
  },
  ja: {
    hero: "なんでもランク付け。ほかの人のリストを自分流に並べることも。",
    sections: "セクション",
    popular: "人気",
    popularNote: "開いてドラッグするだけ。アカウントは要りません。",
    startLists: "まずはここから",
  },
  ar: {
    hero: "رتّب أي شيء، أو خذ قائمة شخص آخر ورتّبها بطريقتك.",
    sections: "الأقسام",
    popular: "الأكثر رواجًا",
    popularNote: "افتح واحدة وابدأ السحب. لا حاجة إلى حساب.",
    startLists: "للبدء",
  },
};

export interface PaintedSection {
  id: string;
  tint: { light: string; dark: string };
  names: InEachLanguage;
}

/** The site's sections with their colours, as the live site had them on 27.12.2026. */
export const HOME_SECTIONS: readonly PaintedSection[] = [
  {
    id: "anime",
    tint: { light: "#7E4E74", dark: "#64405E" },
    names: {
      en: "Anime",
      uk: "Аніме",
      ru: "Аниме",
      es: "Anime",
      "pt-BR": "Anime",
      de: "Anime",
      fr: "Animé",
      pl: "Anime",
      tr: "Anime",
      ja: "アニメ",
      ar: "أنمي",
    },
  },
  {
    id: "games",
    tint: { light: "#3D6B58", dark: "#345649" },
    names: {
      en: "Games",
      uk: "Ігри",
      ru: "Игры",
      es: "Juegos",
      "pt-BR": "Jogos",
      de: "Spiele",
      fr: "Jeux",
      pl: "Gry",
      tr: "Oyunlar",
      ja: "ゲーム",
      ar: "ألعاب",
    },
  },
  {
    id: "film_tv",
    tint: { light: "#3E4A6C", dark: "#343D58" },
    names: {
      en: "Film & TV",
      uk: "Кіно і серіали",
      ru: "Кино и сериалы",
      es: "Cine y TV",
      "pt-BR": "Cinema e TV",
      de: "Film & TV",
      fr: "Cinéma et TV",
      pl: "Film i TV",
      tr: "Film ve Dizi",
      ja: "映画・ドラマ",
      ar: "أفلام ومسلسلات",
    },
  },
  {
    id: "music",
    tint: { light: "#62508A", dark: "#4F426F" },
    names: {
      en: "Music",
      uk: "Музика",
      ru: "Музыка",
      es: "Música",
      "pt-BR": "Música",
      de: "Musik",
      fr: "Musique",
      pl: "Muzyka",
      tr: "Müzik",
      ja: "音楽",
      ar: "موسيقى",
    },
  },
  {
    id: "books",
    tint: { light: "#7A5B3F", dark: "#614A37" },
    names: {
      en: "Books",
      uk: "Книги",
      ru: "Книги",
      es: "Libros",
      "pt-BR": "Livros",
      de: "Bücher",
      fr: "Livres",
      pl: "Książki",
      tr: "Kitaplar",
      ja: "本",
      ar: "كتب",
    },
  },
  {
    id: "food",
    tint: { light: "#9A5638", dark: "#794732" },
    names: {
      en: "Food",
      uk: "Їжа",
      ru: "Еда",
      es: "Comida",
      "pt-BR": "Comida",
      de: "Essen",
      fr: "Cuisine",
      pl: "Jedzenie",
      tr: "Yemek",
      ja: "グルメ",
      ar: "طعام",
    },
  },
  {
    id: "sport",
    tint: { light: "#2F6A76", dark: "#2A5560" },
    names: {
      en: "Sport",
      uk: "Спорт",
      ru: "Спорт",
      es: "Deporte",
      "pt-BR": "Esporte",
      de: "Sport",
      fr: "Sport",
      pl: "Sport",
      tr: "Spor",
      ja: "スポーツ",
      ar: "رياضة",
    },
  },
  {
    id: "people",
    tint: { light: "#76586A", dark: "#5E4857" },
    names: {
      en: "People",
      uk: "Люди",
      ru: "Люди",
      es: "Personas",
      "pt-BR": "Pessoas",
      de: "Menschen",
      fr: "Personnes",
      pl: "Ludzie",
      tr: "Kişiler",
      ja: "人物",
      ar: "أشخاص",
    },
  },
  {
    id: "animals",
    tint: { light: "#53653E", dark: "#445236" },
    names: {
      en: "Animals",
      uk: "Тварини",
      ru: "Животные",
      es: "Animales",
      "pt-BR": "Animais",
      de: "Tiere",
      fr: "Animaux",
      pl: "Zwierzęta",
      tr: "Hayvanlar",
      ja: "動物",
      ar: "حيوانات",
    },
  },
  {
    id: "cars",
    tint: { light: "#7B5800", dark: "#624814" },
    names: {
      en: "Cars",
      uk: "Автомобілі",
      ru: "Автомобили",
      es: "Coches",
      "pt-BR": "Carros",
      de: "Autos",
      fr: "Voitures",
      pl: "Samochody",
      tr: "Arabalar",
      ja: "自動車",
      ar: "سيارات",
    },
  },
  {
    id: "other",
    tint: { light: "#55566A", dark: "#454656" },
    names: {
      en: "Other",
      uk: "Інше",
      ru: "Другое",
      es: "Otros",
      "pt-BR": "Outros",
      de: "Sonstiges",
      fr: "Autre",
      pl: "Inne",
      tr: "Diğer",
      ja: "その他",
      ar: "أخرى",
    },
  },
];
