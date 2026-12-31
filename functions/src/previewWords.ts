/**
 * The words of a link's preview in the site's languages. A page speaks one
 * language, its reader's (pageLanguage): the site's own words in it, a house
 * list's words translated where the list has them, and a person's list as
 * they wrote it, never translated. Pure: pages.ts reads the documents and
 * the request, this decides the words.
 */

type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

interface Words {
  /** The line of an editorial list: so many cards waiting to be ranked. */
  toRank: Plural;
  /** The line of a ranking of one, counted by the list's cards: `{placed}` of `{n}`. */
  visitorRanked: Plural;
  /** A list card's count of cards. */
  cards: Plural;
  /** A ranking card's line, counted by the list's cards. */
  rankedHead: Plural;
  /** Under a ranking card's rows, the tiers it had no room for. */
  moreTiers: Plural;
  untitled: string;
  /** OpenGraph's name for the language. */
  ogLocale: string;
  /** A person's list's line: so many cards, ranked by `{author}`. */
  rankedBy: Plural;
  /** A ranking of a person's list: `{placed}` of `{n}`, on `{author}`'s list. */
  visitorRankedOn: Plural;
  /** The author a list without a name is put down to, as `{name}` reads in [by] and [listOf]. */
  someone: string;
  /** A card's byline: `{name}`, laid out on its own. */
  by: string;
  /** Whose list a ranking card ranks: `{name}`. */
  listOf: string;
  /** A person's card: the cards they placed. English says it with the section's noun. */
  rankedCards: Plural;
  /** A person's card, after the next tier's names: every card the list has. */
  seeAll: Plural;
  /** A person's card's invitation, with the label of the row shown: `{tier}`. */
  myTier: string;
  /** The same on a list nobody has placed yet, asked of the reader: `{tier}`. */
  yourTier: string;
  /** Instead of it where the first tier's name is long: the site's ranking.rankIt. */
  rankIt: string;
  /** The page a link gets when the site is not answering (503). */
  unavailable: { heading: string; later: string; retry: string; home: string };
}

/**
 * The site's words where it has them (src/strings/locales: card.items,
 * card.moreTiers, ranking.byVisitor and placedOf, untitled); the rest in
 * their style.
 */
const WORDS: Record<string, Words> = {
  en: {
    toRank: { one: "{n} item to rank", other: "{n} items to rank" },
    visitorRanked: {
      one: "A visitor ranked {placed} of {n} item",
      other: "A visitor ranked {placed} of {n} items",
    },
    cards: { one: "{n} card", other: "{n} cards" },
    rankedHead: {
      one: "ranked by a visitor · {placed} of {n} card placed",
      other: "ranked by a visitor · {placed} of {n} cards placed",
    },
    moreTiers: { one: "and {n} more tier", other: "and {n} more tiers" },
    untitled: "Untitled list",
    ogLocale: "en_US",
    rankedBy: { one: "{n} item ranked by {author}", other: "{n} items ranked by {author}" },
    visitorRankedOn: {
      one: "A visitor ranked {placed} of {n} item on {author}’s list",
      other: "A visitor ranked {placed} of {n} items on {author}’s list",
    },
    someone: "someone",
    by: "by {name}",
    listOf: "{name}’s list",
    rankedCards: { one: "{n} card ranked", other: "{n} cards ranked" },
    seeAll: { other: "open the list to see all {n}" },
    myTier: "My {tier} tier. What’s yours?",
    yourTier: "What’s your {tier} tier?",
    rankIt: "Rank it yourself",
    unavailable: {
      heading: "TierYourLife is not answering right now",
      later: "Try again in a moment.",
      retry: "Try again",
      home: "Go to TierYourLife",
    },
  },
  ar: {
    toRank: {
      zero: "لا بطاقات للترتيب",
      one: "بطاقة واحدة للترتيب",
      two: "بطاقتان للترتيب",
      few: "{n} بطاقات للترتيب",
      many: "{n} بطاقة للترتيب",
      other: "{n} بطاقة للترتيب",
    },
    visitorRanked: {
      one: "رتّب زائر {placed} من بطاقة واحدة",
      two: "رتّب زائر {placed} من بطاقتين",
      few: "رتّب زائر {placed} من {n} بطاقات",
      other: "رتّب زائر {placed} من {n} بطاقة",
    },
    cards: {
      zero: "لا بطاقات",
      one: "بطاقة واحدة",
      two: "بطاقتان",
      few: "{n} بطاقات",
      many: "{n} بطاقة",
      other: "{n} بطاقة",
    },
    rankedHead: { other: "رتّبه زائر · وُضع {placed} من {n}" },
    moreTiers: {
      zero: "ولا مستويات أخرى",
      one: "ومستوى آخر",
      two: "ومستويان آخران",
      few: "و{n} مستويات أخرى",
      many: "و{n} مستوى آخر",
      other: "و{n} مستوى آخر",
    },
    untitled: "قائمة بلا عنوان",
    ogLocale: "ar_AR",
    rankedBy: {
      zero: "لا بطاقات رتّبها {author}",
      one: "بطاقة واحدة رتّبها {author}",
      two: "بطاقتان رتّبهما {author}",
      few: "{n} بطاقات رتّبها {author}",
      many: "{n} بطاقة رتّبها {author}",
      other: "{n} بطاقة رتّبها {author}",
    },
    visitorRankedOn: {
      one: "رتّب زائر {placed} من بطاقة واحدة في قائمة {author}",
      two: "رتّب زائر {placed} من بطاقتين في قائمة {author}",
      few: "رتّب زائر {placed} من {n} بطاقات في قائمة {author}",
      other: "رتّب زائر {placed} من {n} بطاقة في قائمة {author}",
    },
    someone: "شخص ما",
    by: "بواسطة {name}",
    listOf: "قائمة {name}",
    rankedCards: {
      zero: "لا بطاقات مرتّبة",
      one: "بطاقة واحدة مرتّبة",
      two: "بطاقتان مرتّبتان",
      few: "{n} بطاقات مرتّبة",
      many: "{n} بطاقة مرتّبة",
      other: "{n} بطاقة مرتّبة",
    },
    seeAll: { other: "افتح القائمة لرؤية جميع البطاقات وعددها {n}" },
    myTier: "مستواي {tier}. وأنت؟",
    yourTier: "ماذا تضع في المستوى {tier}؟",
    rankIt: "رتّبها بنفسك",
    unavailable: {
      heading: "TierYourLife لا يستجيب الآن",
      later: "حاول مرة أخرى بعد قليل.",
      retry: "إعادة المحاولة",
      home: "الانتقال إلى TierYourLife",
    },
  },
  de: {
    toRank: { one: "{n} Karte zum Einstufen", other: "{n} Karten zum Einstufen" },
    visitorRanked: {
      one: "Ein Besucher hat {placed} von {n} Karte eingestuft",
      other: "Ein Besucher hat {placed} von {n} Karten eingestuft",
    },
    cards: { one: "{n} Karte", other: "{n} Karten" },
    rankedHead: { other: "eingestuft von einem Besucher · {placed} von {n} platziert" },
    moreTiers: { one: "und {n} weitere Stufe", other: "und {n} weitere Stufen" },
    untitled: "Unbenannte Liste",
    ogLocale: "de_DE",
    rankedBy: {
      one: "{n} Karte, eingestuft von {author}",
      other: "{n} Karten, eingestuft von {author}",
    },
    visitorRankedOn: {
      one: "Ein Besucher hat {placed} von {n} Karte in der Liste von {author} eingestuft",
      other: "Ein Besucher hat {placed} von {n} Karten in der Liste von {author} eingestuft",
    },
    someone: "jemandem",
    by: "von {name}",
    listOf: "Liste von {name}",
    rankedCards: { one: "{n} Karte eingestuft", other: "{n} Karten eingestuft" },
    seeAll: { other: "öffne die Liste, um alle {n} zu sehen" },
    myTier: "Meine Stufe {tier}. Und deine?",
    yourTier: "Was kommt bei dir in Stufe {tier}?",
    rankIt: "Ordne sie selbst ein",
    unavailable: {
      heading: "TierYourLife antwortet gerade nicht",
      later: "Versuche es gleich noch einmal.",
      retry: "Erneut versuchen",
      home: "Zu TierYourLife",
    },
  },
  es: {
    toRank: { one: "{n} tarjeta para clasificar", other: "{n} tarjetas para clasificar" },
    visitorRanked: {
      one: "Un visitante clasificó {placed} de {n} tarjeta",
      other: "Un visitante clasificó {placed} de {n} tarjetas",
    },
    cards: { one: "{n} tarjeta", other: "{n} tarjetas" },
    rankedHead: { other: "clasificada por un visitante · {placed} de {n} colocadas" },
    moreTiers: { one: "y {n} nivel más", other: "y {n} niveles más" },
    untitled: "Lista sin título",
    ogLocale: "es_ES",
    rankedBy: {
      one: "{n} tarjeta clasificada por {author}",
      other: "{n} tarjetas clasificadas por {author}",
    },
    visitorRankedOn: {
      one: "Un visitante clasificó {placed} de {n} tarjeta en la lista de {author}",
      other: "Un visitante clasificó {placed} de {n} tarjetas en la lista de {author}",
    },
    someone: "alguien",
    by: "de {name}",
    listOf: "lista de {name}",
    rankedCards: { one: "{n} tarjeta clasificada", other: "{n} tarjetas clasificadas" },
    seeAll: { other: "abre la lista para ver las {n}" },
    myTier: "Mi nivel {tier}. ¿Y el tuyo?",
    yourTier: "¿Qué pones en tu nivel {tier}?",
    rankIt: "Clasifícala tú",
    unavailable: {
      heading: "TierYourLife no responde en este momento",
      later: "Vuelve a intentarlo en un momento.",
      retry: "Reintentar",
      home: "Ir a TierYourLife",
    },
  },
  fr: {
    toRank: { one: "{n} carte à classer", other: "{n} cartes à classer" },
    visitorRanked: {
      one: "Un visiteur a classé {placed} carte sur {n}",
      other: "Un visiteur a classé {placed} cartes sur {n}",
    },
    cards: { one: "{n} carte", other: "{n} cartes" },
    rankedHead: { other: "classé par un visiteur · {placed} sur {n} placées" },
    moreTiers: { one: "et {n} autre rang", other: "et {n} autres rangs" },
    untitled: "Liste sans titre",
    ogLocale: "fr_FR",
    rankedBy: { one: "{n} carte classée par {author}", other: "{n} cartes classées par {author}" },
    visitorRankedOn: {
      one: "Un visiteur a classé {placed} carte sur {n} dans la liste de {author}",
      other: "Un visiteur a classé {placed} cartes sur {n} dans la liste de {author}",
    },
    someone: "quelqu’un",
    by: "par {name}",
    listOf: "liste de {name}",
    rankedCards: { one: "{n} carte classée", other: "{n} cartes classées" },
    seeAll: { other: "ouvrez la liste pour voir les {n}" },
    myTier: "Mon rang {tier}. Et le tien ?",
    yourTier: "Que mettez-vous au rang {tier} ?",
    rankIt: "Classez-la vous-même",
    unavailable: {
      heading: "TierYourLife ne répond pas pour le moment",
      later: "Réessayez dans un instant.",
      retry: "Réessayer",
      home: "Aller sur TierYourLife",
    },
  },
  ja: {
    toRank: { other: "ランク付けするカード {n} 枚" },
    visitorRanked: { other: "訪問者が {n} 枚中 {placed} 枚をランク付け" },
    cards: { other: "カード {n} 枚" },
    rankedHead: { other: "訪問者による · {n} 枚中 {placed} 枚を配置" },
    moreTiers: { other: "ほか{n}個のティア" },
    untitled: "無題のリスト",
    ogLocale: "ja_JP",
    rankedBy: { other: "{author} がランク付けしたカード {n} 枚" },
    visitorRankedOn: { other: "訪問者が {author} のリストの {n} 枚中 {placed} 枚をランク付け" },
    someone: "誰か",
    by: "{name} 作",
    listOf: "{name} のリスト",
    rankedCards: { other: "{n} 枚をランク付け" },
    seeAll: { other: "リストを開いて全 {n} 枚を見る" },
    myTier: "私の {tier} ティア。あなたは？",
    yourTier: "あなたの {tier} ティアは？",
    rankIt: "自分でランク付け",
    unavailable: {
      heading: "TierYourLife は現在応答していません",
      later: "しばらくしてからもう一度お試しください。",
      retry: "再試行",
      home: "TierYourLife へ移動",
    },
  },
  pl: {
    toRank: {
      one: "{n} karta do ułożenia",
      few: "{n} karty do ułożenia",
      many: "{n} kart do ułożenia",
      other: "{n} karty do ułożenia",
    },
    visitorRanked: {
      one: "Odwiedzający ocenił {placed} z {n} karty",
      few: "Odwiedzający ocenił {placed} z {n} kart",
      many: "Odwiedzający ocenił {placed} z {n} kart",
      other: "Odwiedzający ocenił {placed} z {n} karty",
    },
    cards: { one: "{n} karta", few: "{n} karty", many: "{n} kart", other: "{n} karty" },
    rankedHead: { other: "ocenione przez odwiedzającego · Umieszczono {placed} z {n}" },
    moreTiers: {
      one: "i jeszcze {n} poziom",
      few: "i jeszcze {n} poziomy",
      many: "i jeszcze {n} poziomów",
      other: "i jeszcze {n} poziomu",
    },
    untitled: "Lista bez tytułu",
    ogLocale: "pl_PL",
    rankedBy: {
      one: "{n} karta · ranking autorstwa {author}",
      few: "{n} karty · ranking autorstwa {author}",
      many: "{n} kart · ranking autorstwa {author}",
      other: "{n} karty · ranking autorstwa {author}",
    },
    visitorRankedOn: {
      one: "Odwiedzający ocenił {placed} z {n} karty na liście autorstwa {author}",
      few: "Odwiedzający ocenił {placed} z {n} kart na liście autorstwa {author}",
      many: "Odwiedzający ocenił {placed} z {n} kart na liście autorstwa {author}",
      other: "Odwiedzający ocenił {placed} z {n} karty na liście autorstwa {author}",
    },
    someone: "kogoś",
    by: "autorstwa {name}",
    listOf: "lista autorstwa {name}",
    rankedCards: {
      one: "{n} karta oceniona",
      few: "{n} karty ocenione",
      many: "{n} kart ocenionych",
      other: "{n} karty ocenione",
    },
    seeAll: { other: "otwórz listę, aby zobaczyć wszystkie {n}" },
    myTier: "Mój poziom {tier}. A twój?",
    yourTier: "Co u ciebie na poziomie {tier}?",
    rankIt: "Oceń po swojemu",
    unavailable: {
      heading: "TierYourLife w tej chwili nie odpowiada",
      later: "Spróbuj ponownie za chwilę.",
      retry: "Spróbuj ponownie",
      home: "Przejdź do TierYourLife",
    },
  },
  "pt-BR": {
    toRank: { one: "{n} card para classificar", other: "{n} cards para classificar" },
    visitorRanked: {
      one: "Um visitante classificou {placed} de {n} card",
      other: "Um visitante classificou {placed} de {n} cards",
    },
    cards: { one: "{n} card", other: "{n} cards" },
    rankedHead: { other: "classificada por um visitante · {placed} de {n} colocados" },
    moreTiers: { one: "e mais {n} nível", other: "e mais {n} níveis" },
    untitled: "Lista sem título",
    ogLocale: "pt_BR",
    rankedBy: {
      one: "{n} card classificado por {author}",
      other: "{n} cards classificados por {author}",
    },
    visitorRankedOn: {
      one: "Um visitante classificou {placed} de {n} card na lista de {author}",
      other: "Um visitante classificou {placed} de {n} cards na lista de {author}",
    },
    someone: "alguém",
    by: "por {name}",
    listOf: "lista de {name}",
    rankedCards: { one: "{n} card classificado", other: "{n} cards classificados" },
    seeAll: { other: "abra a lista para ver todos os {n}" },
    myTier: "Meu nível {tier}. E o seu?",
    yourTier: "O que entra no seu nível {tier}?",
    rankIt: "Classifique você",
    unavailable: {
      heading: "O TierYourLife não está respondendo agora",
      later: "Tente novamente em instantes.",
      retry: "Tentar novamente",
      home: "Ir para o TierYourLife",
    },
  },
  ru: {
    toRank: {
      one: "{n} карточка, чтобы разложить",
      few: "{n} карточки, чтобы разложить",
      many: "{n} карточек, чтобы разложить",
      other: "{n} карточки, чтобы разложить",
    },
    visitorRanked: {
      one: "Посетитель разложил {placed} из {n} карточки",
      few: "Посетитель разложил {placed} из {n} карточек",
      many: "Посетитель разложил {placed} из {n} карточек",
      other: "Посетитель разложил {placed} из {n} карточки",
    },
    cards: {
      one: "{n} карточка",
      few: "{n} карточки",
      many: "{n} карточек",
      other: "{n} карточки",
    },
    rankedHead: { other: "разложил посетитель · Разложено {placed} из {n}" },
    moreTiers: {
      one: "и ещё {n} уровень",
      few: "и ещё {n} уровня",
      many: "и ещё {n} уровней",
      other: "и ещё {n} уровня",
    },
    untitled: "Список без названия",
    ogLocale: "ru_RU",
    rankedBy: {
      one: "{n} карточка · рейтинг от {author}",
      few: "{n} карточки · рейтинг от {author}",
      many: "{n} карточек · рейтинг от {author}",
      other: "{n} карточки · рейтинг от {author}",
    },
    visitorRankedOn: {
      one: "Посетитель разложил {placed} из {n} карточки в списке от {author}",
      few: "Посетитель разложил {placed} из {n} карточек в списке от {author}",
      many: "Посетитель разложил {placed} из {n} карточек в списке от {author}",
      other: "Посетитель разложил {placed} из {n} карточки в списке от {author}",
    },
    someone: "кого-то",
    by: "от {name}",
    listOf: "список от {name}",
    rankedCards: {
      one: "{n} карточка в рейтинге",
      few: "{n} карточки в рейтинге",
      many: "{n} карточек в рейтинге",
      other: "{n} карточки в рейтинге",
    },
    seeAll: { other: "откройте список, чтобы увидеть все {n}" },
    myTier: "Мой уровень {tier}. А твой?",
    yourTier: "Что у вас на уровне {tier}?",
    rankIt: "Разложите сами",
    unavailable: {
      heading: "TierYourLife сейчас не отвечает",
      later: "Попробуйте ещё раз через минуту.",
      retry: "Попробовать снова",
      home: "Перейти на TierYourLife",
    },
  },
  tr: {
    toRank: { other: "Sıralanacak {n} kart" },
    visitorRanked: { other: "Bir ziyaretçi {n} karttan {placed} tanesini sıraladı" },
    cards: { other: "{n} kart" },
    rankedHead: { other: "bir ziyaretçi sıraladı · {placed} / {n} yerleştirildi" },
    moreTiers: { other: "ve {n} seviye daha" },
    untitled: "Başlıksız liste",
    ogLocale: "tr_TR",
    rankedBy: { other: "{author} tarafından sıralanan {n} kart" },
    visitorRankedOn: {
      other:
        "Bir ziyaretçi, {author} tarafından hazırlanan listedeki {n} karttan {placed} tanesini sıraladı",
    },
    someone: "birisi",
    by: "{name} tarafından",
    listOf: "{name} tarafından hazırlanan liste",
    rankedCards: { other: "{n} kart sıralandı" },
    seeAll: { other: "{n} kartın hepsini görmek için listeyi aç" },
    myTier: "Benim {tier} seviyem. Seninki?",
    yourTier: "Sizin {tier} seviyenizde ne var?",
    rankIt: "Kendiniz sıralayın",
    unavailable: {
      heading: "TierYourLife şu anda yanıt vermiyor",
      later: "Birazdan tekrar dene.",
      retry: "Tekrar dene",
      home: "TierYourLife’a git",
    },
  },
  uk: {
    toRank: {
      one: "{n} картка, щоб розкласти",
      few: "{n} картки, щоб розкласти",
      many: "{n} карток, щоб розкласти",
      other: "{n} картки, щоб розкласти",
    },
    visitorRanked: {
      one: "Відвідувач розклав {placed} із {n} картки",
      few: "Відвідувач розклав {placed} із {n} карток",
      many: "Відвідувач розклав {placed} із {n} карток",
      other: "Відвідувач розклав {placed} із {n} картки",
    },
    cards: { one: "{n} картка", few: "{n} картки", many: "{n} карток", other: "{n} картки" },
    rankedHead: { other: "розклав відвідувач · Розкладено {placed} із {n}" },
    moreTiers: {
      one: "і ще {n} рівень",
      few: "і ще {n} рівні",
      many: "і ще {n} рівнів",
      other: "і ще {n} рівня",
    },
    untitled: "Список без назви",
    ogLocale: "uk_UA",
    rankedBy: {
      one: "{n} картка · рейтинг від {author}",
      few: "{n} картки · рейтинг від {author}",
      many: "{n} карток · рейтинг від {author}",
      other: "{n} картки · рейтинг від {author}",
    },
    visitorRankedOn: {
      one: "Відвідувач розклав {placed} із {n} картки в списку від {author}",
      few: "Відвідувач розклав {placed} із {n} карток у списку від {author}",
      many: "Відвідувач розклав {placed} із {n} карток у списку від {author}",
      other: "Відвідувач розклав {placed} із {n} картки в списку від {author}",
    },
    someone: "когось",
    by: "від {name}",
    listOf: "список від {name}",
    rankedCards: {
      one: "{n} картка в рейтингу",
      few: "{n} картки в рейтингу",
      many: "{n} карток у рейтингу",
      other: "{n} картки в рейтингу",
    },
    seeAll: { other: "відкрийте список, щоб побачити всі {n}" },
    myTier: "Мій рівень {tier}. А твій?",
    yourTier: "Що у вас на рівні {tier}?",
    rankIt: "Розкладіть самі",
    unavailable: {
      heading: "TierYourLife зараз не відповідає",
      later: "Спробуйте ще раз за хвилину.",
      retry: "Спробувати ще раз",
      home: "Перейти на TierYourLife",
    },
  },
};

/** The language a house list is written in, and the one a page falls back to. */
export const AS_WRITTEN = "en";

export const PREVIEW_LOCALES: readonly string[] = Object.keys(WORDS);

export const wordsFor = (locale: string): Words => WORDS[locale] ?? (WORDS.en as Words);

/**
 * [template] with each `{name}` filled in at once: a number in the language's
 * own way of writing it (Arabic's digits as Intl writes them), a text as it
 * is. In one pass, so a title that says "{author}" stays as it was written.
 */
export function fill(
  locale: string,
  template: string,
  values: Record<string, number | string>,
): string {
  const number = new Intl.NumberFormat(locale);
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    if (value === undefined) return whole;
    return typeof value === "number" ? number.format(value) : value;
  });
}

/** One of a plural's forms for [n], with [n] and any other value filled in. */
export function say(
  locale: string,
  plural: Plural,
  n: number,
  values: Record<string, number | string> = {},
): string {
  const form = plural[new Intl.PluralRules(locale).select(n)] ?? plural.other;
  return fill(locale, form, { ...values, n });
}

/**
 * A line around a name, in the two pieces either side of it: a card lays the
 * name out on its own, so a name in another script does not turn the words
 * beside it round.
 */
export function around(template: string): { before: string; after: string } {
  const at = template.indexOf("{name}");
  return at < 0
    ? { before: template, after: "" }
    : { before: template.slice(0, at), after: template.slice(at + "{name}".length) };
}

/** Languages written from right to left, by their base tags; of the site's own, Arabic. */
const RIGHT_TO_LEFT: ReadonlySet<string> = new Set([
  "ar",
  "ckb",
  "dv",
  "fa",
  "he",
  "iw",
  "ps",
  "sd",
  "ug",
  "ur",
  "yi",
]);

export const directionOf = (locale: string): "ltr" | "rtl" =>
  RIGHT_TO_LEFT.has(locale) ? "rtl" : "ltr";

/** One of the site's locales a tag names, `pt` and `pt-PT` the Brazilian one; null for none. */
function localeOf(tag: string): string | null {
  const clean = tag.trim().toLowerCase();
  const exact = PREVIEW_LOCALES.find((locale) => locale.toLowerCase() === clean);
  if (exact !== undefined) return exact;
  const language = clean.split("-")[0];
  return PREVIEW_LOCALES.find((locale) => locale.toLowerCase().split("-")[0] === language) ?? null;
}

/** An Accept-Language header's languages, most wanted first. */
function wantedOf(header: string): string[] {
  return header
    .split(",")
    .map((part, index) => {
      const [tag = "", ...params] = part.split(";");
      const q = params.map((p) => /^\s*q=([\d.]+)\s*$/.exec(p)?.[1]).find((v) => v !== undefined);
      return { tag: tag.trim(), q: q === undefined ? 1 : Number(q), index };
    })
    .filter((one) => one.tag !== "" && one.tag !== "*" && one.q > 0)
    .sort((a, b) => b.q - a.q || a.index - b.index)
    .map((one) => one.tag);
}

/** What a request says of the language its page should speak. */
export interface AskedLanguage {
  /** `?hl=` in the address: the site's own links, and the picture's. */
  hl?: unknown;
  /** `?lang=`, the app's own word for the same (src/lib/locale.ts), taken as well. */
  lang?: unknown;
  acceptLanguage?: string;
}

/**
 * The one language a page speaks, picked once for the whole answer (audit
 * WB29): the one the address names (`hl`, else `lang`), else the first of the
 * reader's languages the site speaks, else English. Any list: a house list's
 * words follow where it has them, a person's own words never do. `named`
 * says the address chose it, so the answer does not depend on the reader's
 * languages. The app opens a page by the same rule (src/lib/locale.ts).
 * `unspoken` is the reader's first language when the site does not speak it.
 */
export function pageLanguage(asked: AskedLanguage): PageLanguage {
  for (const named of [asked.hl, asked.lang]) {
    const locale = typeof named === "string" ? localeOf(named) : null;
    if (locale !== null) return { locale, named: true };
  }
  const wanted = wantedOf(asked.acceptLanguage ?? "");
  const first = wanted[0];
  const base = first === undefined || localeOf(first) !== null ? null : baseLanguage(first);
  const unspoken = base === null ? {} : { unspoken: base };
  for (const tag of wanted) {
    const locale = localeOf(tag);
    if (locale !== null) return { locale, named: false, ...unspoken };
  }
  return { locale: AS_WRITTEN, named: false, ...unspoken };
}

/** The language a page was answered in, and whether its address named it. */
export interface PageLanguage {
  locale: string;
  named: boolean;
  /** The reader's first language, by its base tag ("fa"), when the site does not speak it. */
  unspoken?: string;
}

/** The base of a language's tag, "fa" of "fa-IR"; null for what is no such tag. */
export function baseLanguage(tag: unknown): string | null {
  if (typeof tag !== "string") return null;
  return /^([a-z]{2,3})(?:[-_]|$)/.exec(tag.trim().toLowerCase())?.[1] ?? null;
}

/** For a list's words: none of its translations, each text as its author wrote it. */
const AUTHORS_WORDS = "";

/**
 * The language a list's own words are read in: the page's, or the author's
 * when it is the reader's own and the site does not speak it. A Persian
 * reader was shown a Persian list in English (31.12.2026). The app reads
 * them by the same rule (src/lib/translated.ts wordsLocale).
 */
export const wordsLocale = (page: PageLanguage, listLanguage: unknown): string =>
  page.unspoken !== undefined && page.unspoken === baseLanguage(listLanguage)
    ? AUTHORS_WORDS
    : page.locale;

/** The list's language where [wordsIn], as wordsLocale gives it, is the author's; undefined where it is the page's. */
export const authorsLanguage = (wordsIn: string, listLanguage: unknown): string | undefined =>
  wordsIn === AUTHORS_WORDS ? (baseLanguage(listLanguage) ?? undefined) : undefined;

const ITS_LETTER = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thaana}]/u;

/**
 * How an author's word is marked where the page speaks another language: with
 * its language, and from right to left where that is written so, a name that
 * begins in Latin letters too. A name in Latin letters alone goes its own way,
 * or "Dune (2021)" would open with its bracket. Without a language, only the
 * direction the word itself has.
 * As the app marks it (src/lib/translated.ts saidIn).
 */
export function saidIn(
  language: string | undefined,
  text: string,
): { lang?: string; dir: "auto" | "rtl" } {
  if (language === undefined) return { dir: "auto" };
  const rtl = RIGHT_TO_LEFT.has(language) && ITS_LETTER.test(text);
  return { lang: language, dir: rtl ? "rtl" : "auto" };
}

const isMap = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const textOf = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null;

export interface Translator {
  title: (title: string) => string;
  word: (text: string) => string;
}

/**
 * A house list's words in [locale], as the site's listIn (src/lib/translated.ts)
 * gives them: each text by its translation where it has one, as written where
 * it has none.
 */
export function translatorFor(translations: unknown, names: unknown, locale: string): Translator {
  const words = isMap(translations) ? translations[locale] : undefined;
  const word = (text: string): string => (isMap(words) ? textOf(words[text]) : null) ?? text;
  const name = isMap(names) ? textOf(names[locale]) : null;
  return { title: (title) => name ?? word(title), word };
}
