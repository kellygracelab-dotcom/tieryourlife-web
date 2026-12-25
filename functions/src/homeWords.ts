import type { TitleAndDescription } from "./searchWords";

export interface HomeWords extends TitleAndDescription {
  /** What the site is, said on the page itself (src/pages/HomePage.tsx). */
  intro: string;
}

/**
 * The home page's words in the site's languages (Marketing, 25.12.2026; audit
 * WB30). A file of their own: the site reads them too (src/lib/pageHead.ts),
 * and has no use for the other pages' words.
 */
export const HOME_WORDS: Readonly<Record<string, HomeWords>> = {
  en: {
    title: "Tier List Maker with Ready-Made Lists",
    description:
      "Make a tier list of anything or take a ready one: anime, games, films, food. Rank from S to D and settle close calls in duels. Free.",
    intro:
      "TierYourLife is a place to rank the things you have opinions about: films, games, food, anything. Take a ready tier list or make your own, sort the cards from S to D, and when you can’t decide, let two cards face off.",
  },
  ru: {
    title: "Создать тир-лист онлайн: готовые списки",
    description:
      "Создайте тир-лист на любую тему или возьмите готовый: аниме, игры, фильмы, еда. Раскладывайте от S до D, спорное решайте в дуэлях. Бесплатно.",
    intro:
      "TierYourLife — место, где можно разложить по уровням всё, о чём у вас есть мнение: фильмы, игры, еду, что угодно. Возьмите готовый тир-лист или составьте свой, разложите карточки от S до D, а если не можете выбрать, сравните две карточки в дуэли.",
  },
  uk: {
    title: "Створити tier list онлайн: готові списки",
    description:
      "Створіть тір-лист на будь-яку тему або візьміть готовий: аніме, ігри, фільми, їжа. Розкладайте від S до D, спірне вирішуйте в дуелях. Безкоштовно.",
    intro:
      "TierYourLife — місце, де можна розкласти по рівнях усе, про що у вас є думка: фільми, ігри, їжу, що завгодно. Візьміть готовий тір-лист або складіть свій, розкладіть картки від S до D, а якщо не можете обрати, порівняйте дві картки в дуелі.",
  },
  de: {
    title: "Tier List erstellen: fertige Listen online",
    description:
      "Erstelle eine Tierlist zu allem oder nimm eine fertige: Anime, Spiele, Filme, Essen. Ordne von S bis D und kläre Streitfälle im Duell. Kostenlos.",
    intro:
      "Auf TierYourLife ordnest du alles ein, wozu du eine Meinung hast: Filme, Spiele, Essen, was du willst. Nimm eine fertige Tierlist oder mach deine eigene, verteile die Karten von S bis D, und wenn du dich nicht entscheiden kannst, lass zwei Karten im Duell gegeneinander antreten.",
  },
  es: {
    title: "Crea tu tier list online: listas ya hechas",
    description:
      "Haz una tier list de lo que quieras o usa una ya hecha: anime, juegos, películas, comida. Clasifica de S a D y resuelve las dudas en duelos. Gratis.",
    intro:
      "En TierYourLife puedes clasificar cualquier cosa sobre la que tengas opinión: películas, juegos, comida, lo que quieras. Usa una tier list ya hecha o crea la tuya, reparte las tarjetas de S a D y, si no te decides, enfrenta dos tarjetas en un duelo.",
  },
  fr: {
    title: "Faire une tier list en ligne : listes toutes prêtes",
    description:
      "Faites une tier list sur n’importe quoi ou prenez-en une toute prête : animés, jeux, films, cuisine. Classez de S à D et tranchez en duels. Gratuit.",
    intro:
      "Sur TierYourLife, vous classez tout ce qui vous inspire un avis : films, jeux, cuisine, ce que vous voulez. Prenez une tier list toute prête ou créez la vôtre, répartissez les cartes de S à D et, si vous hésitez, départagez deux cartes en duel.",
  },
  ja: {
    title: "Tier表作成：すぐ使えるリスト",
    description:
      "何でもTier表（ティアリスト）にできます。アニメ、ゲーム、映画、グルメのリストも用意しています。SからDに並べ、迷ったら対戦で決めましょう。無料。",
    intro:
      "TierYourLifeは、映画、ゲーム、食べ物など、こだわりのあるものを何でもランク付けできるサイトです。用意されたTier表を使うことも、自分で作ることもできます。カードをSからDに並べて、迷ったら2枚を対戦させて決めましょう。",
  },
  pl: {
    title: "Zrób tier listę online: gotowe listy",
    description:
      "Zrób tier listę na dowolny temat albo weź gotową: anime, gry, filmy, jedzenie. Układaj od S do D, a spory rozstrzygaj w pojedynkach. Za darmo.",
    intro:
      "TierYourLife to miejsce, w którym ułożysz wszystko, o czym masz swoje zdanie: filmy, gry, jedzenie, co tylko chcesz. Weź gotową tier listę albo zrób własną, ułóż karty od S do D, a gdy nie możesz się zdecydować, porównaj dwie karty w pojedynku.",
  },
  "pt-BR": {
    title: "Fazer tier list online: listas prontas",
    description:
      "Faça uma tier list de qualquer coisa ou use uma pronta: animes, jogos, filmes, comidas. Classifique de S a D e resolva as dúvidas em duelos. Grátis.",
    intro:
      "No TierYourLife você classifica qualquer coisa sobre a qual tenha opinião: filmes, jogos, comida, o que quiser. Use uma tier list pronta ou crie a sua, distribua os cartões de S a D e, se não conseguir decidir, coloque dois cartões em duelo.",
  },
  tr: {
    title: "Tier list oluşturma: hazır listeler",
    description:
      "İstediğiniz konuda tier list yapın ya da hazırını alın: anime, oyun, film, yemek. S’den D’ye sıralayın, kararsız kalınca düelloda karar verin. Ücretsiz.",
    intro:
      "TierYourLife, hakkında fikriniz olan her şeyi sıralayabileceğiniz bir site: filmler, oyunlar, yemekler, ne isterseniz. Hazır bir tier list alın ya da kendinizinkini yapın, kartları S’den D’ye yerleştirin, karar veremezseniz iki kartı düelloda karşılaştırın.",
  },
  ar: {
    title: "اصنع تير ليست أونلاين: قوائم جاهزة",
    description:
      "اصنع تير ليست لأي موضوع أو خذ واحدة جاهزة: أنمي، ألعاب، أفلام، طعام. رتّب من S إلى D واحسم ما تحتار فيه بالمواجهات. مجانًا.",
    intro:
      "في TierYourLife ترتّب كل ما لك فيه رأي: الأفلام والألعاب والطعام وأي شيء آخر. خذ تير ليست جاهزة أو اصنع قائمتك، ورتّب البطاقات من S إلى D، وإن احترت فضع بطاقتين في مواجهة.",
  },
};
