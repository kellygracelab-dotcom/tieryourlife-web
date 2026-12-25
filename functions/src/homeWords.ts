import type { TitleAndDescription } from "./searchWords";

/**
 * The home page's title and description in the site's languages (Marketing's
 * words, 25.12.2026; audit WB30). A file of their own: the site reads them
 * too (src/lib/pageHead.ts), and has no use for the other pages' words.
 */
export const HOME_WORDS: Readonly<Record<string, TitleAndDescription>> = {
  en: {
    title: "Tier List Maker with Ready-Made Lists",
    description:
      "Make a tier list of anything or take a ready one: anime, games, films, food. Rank from S to D, settle doubts in duels, share the result. Free.",
  },
  es: {
    title: "Crea tu tier list online: listas ya hechas",
    description:
      "Haz una tier list de lo que quieras o usa una ya hecha: anime, juegos, películas, comida. Clasifica de S a D, decide en duelos y compártela. Gratis.",
  },
  "pt-BR": {
    title: "Fazer tier list online: listas prontas",
    description:
      "Faça uma tier list de qualquer coisa ou use uma pronta: animes, jogos, filmes, comidas. Classifique de S a D, decida em duelos e compartilhe. Grátis.",
  },
  ru: {
    title: "Создать тир-лист онлайн: готовые листы",
    description:
      "Создайте тирлист чего угодно или пройдите готовый: аниме, игры, фильмы, еда. Разложите от S до D, спорное решите в дуэлях, поделитесь. Бесплатно.",
  },
  uk: {
    title: "Створити tier list онлайн: готові списки",
    description:
      "Створіть тірліст будь-чого або пройдіть готовий: аніме, ігри, фільми, їжа. Розкладіть від S до D, спірне вирішіть у дуелях, поділіться. Безкоштовно.",
  },
  de: {
    title: "Tier List erstellen: fertige Listen online",
    description:
      "Erstelle eine Tierlist zu allem oder nimm eine fertige: Anime, Spiele, Filme, Essen. Ordne von S bis D, entscheide im Duell, teile sie. Kostenlos.",
  },
  fr: {
    title: "Faire une tier list en ligne : listes prêtes",
    description:
      "Faites une tier list de tout ou prenez-en une prête : anime, jeux, films, cuisine. Classez de S à D, tranchez en duels, partagez. Gratuit.",
  },
  ja: {
    title: "Tier表作成：すぐ使えるリスト",
    description:
      "何でもTier表（ティアリスト）にできます。アニメ、ゲーム、映画、食べ物の用意されたリストも使えます。SからDに並べ、迷ったら対決で決めて共有。無料。",
  },
  pl: {
    title: "Zrób tier listę online: gotowe listy",
    description:
      "Zrób tier listę czegokolwiek albo weź gotową: anime, gry, filmy, jedzenie. Układaj od S do D, spory rozstrzygaj w pojedynkach. Za darmo.",
  },
  tr: {
    title: "Tier list oluşturma: hazır listeler",
    description:
      "Her şeyin tier listini yapın ya da hazır birini alın: anime, oyun, film, yemek. S’den D’ye sıralayın, düelloda karar verin, paylaşın. Ücretsiz.",
  },
  ar: {
    title: "اصنع تير ليست أونلاين: قوائم جاهزة",
    description:
      "اصنع تير ليست لأي شيء أو خذ قائمة جاهزة: أنمي، ألعاب، أفلام، طعام. رتّب من S إلى D، واحسم بالمواجهات، وشارك النتيجة. مجانًا.",
  },
};
