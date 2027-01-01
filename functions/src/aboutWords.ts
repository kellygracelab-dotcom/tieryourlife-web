/**
 * What /about says, for the page's own HTML (aboutPaint.ts): the app's words
 * in each of the site's languages. The function cannot read the site's
 * dictionaries, so they are here again, and tests/config/about-words.test.ts
 * holds the two together.
 */
export interface AboutWords {
  title: string;
  what: string;
  app: string;
  appBody: string;
  get: string;
  computer: string;
  creditsTitle: string;
  catalogue: string;
  otherSources: string;
  dataTitle: string;
  privacy: string;
  deleteAccount: string;
}

/** TMDB's terms give this sentence word for word, in English everywhere. */
export const TMDB_NOTICE =
  "This product uses the TMDB API but is not endorsed or certified by TMDB.";

export const ABOUT_WORDS: Readonly<Record<string, AboutWords>> = {
  en: {
    title: "About",
    what: "Rank anything into tiers, or take someone else’s list and rank it your way. Ranking a list needs no account.",
    app: "Android app",
    appBody:
      "Make, rank and share lists on your phone or tablet. Your lists work offline. Sign in with Google and they are the same here and in the app. On Galaxy Z Flip, you can add the app to the cover screen with Samsung’s Good Lock and look through your lists there.",
    get: "Get it on Google Play",
    computer: "On a computer? Open the Play page and install it to your phone from there.",
    creditsTitle: "Credits",
    catalogue: "The details and pictures of films, series and people come from TMDB.",
    otherSources:
      "Other details and pictures in the catalogue come from AniList, Steam, Open Library, iNaturalist, Wikidata and Wikimedia Commons.",
    dataTitle: "Your data",
    privacy: "Privacy policy",
    deleteAccount: "Delete your account",
  },
  uk: {
    title: "Про сайт",
    what: "Розкладайте що завгодно по рівнях або візьміть чужий список і розкладіть по-своєму. Щоб розкласти список, акаунт не потрібен.",
    app: "Застосунок для Android",
    appBody:
      "Створюйте списки, розкладайте їх і діліться ними з телефона чи планшета. Списки працюють офлайн. Увійдіть через Google, і вони будуть і на сайті, і в застосунку. На Galaxy Z Flip застосунок можна додати на зовнішній екран через Good Lock від Samsung і переглядати списки там.",
    get: "Завантажити з Google Play",
    computer:
      "Ви за компʼютером? Відкрийте сторінку в Google Play і встановіть застосунок на телефон звідти.",
    creditsTitle: "Подяки",
    catalogue: "Відомості й зображення фільмів, серіалів і людей узято з TMDB.",
    otherSources:
      "Інші відомості й зображення в каталозі взято з AniList, Steam, Open Library, iNaturalist, Wikidata та Wikimedia Commons.",
    dataTitle: "Ваші дані",
    privacy: "Політика конфіденційності",
    deleteAccount: "Видалення акаунта",
  },
  ru: {
    title: "О сайте",
    what: "Раскладывайте что угодно по уровням или возьмите чужой список и разложите по-своему. Чтобы разложить список, аккаунт не нужен.",
    app: "Приложение для Android",
    appBody:
      "Создавайте списки, раскладывайте их и делитесь ими с телефона или планшета. Списки работают офлайн. Войдите через Google, и они будут и на сайте, и в приложении. На Galaxy Z Flip приложение можно добавить на внешний экран через Good Lock от Samsung и просматривать списки там.",
    get: "Скачать в Google Play",
    computer:
      "Вы за компьютером? Откройте страницу в Google Play и установите приложение на телефон оттуда.",
    creditsTitle: "Благодарности",
    catalogue: "Сведения и изображения фильмов, сериалов и людей взяты из TMDB.",
    otherSources:
      "Остальные сведения и изображения в каталоге взяты из AniList, Steam, Open Library, iNaturalist, Wikidata и Wikimedia Commons.",
    dataTitle: "Ваши данные",
    privacy: "Политика конфиденциальности",
    deleteAccount: "Удаление аккаунта",
  },
  es: {
    title: "Acerca de",
    what: "Clasifica lo que quieras por niveles, o toma la lista de otra persona y ordénala a tu manera. Para clasificar una lista no hace falta cuenta.",
    app: "App para Android",
    appBody:
      "Crea, clasifica y comparte listas en tu teléfono o tableta. Tus listas funcionan sin conexión. Inicia sesión con Google y serán las mismas aquí y en la app. En el Galaxy Z Flip puedes añadir la app a la pantalla exterior con Good Lock de Samsung y ver allí tus listas.",
    get: "Disponible en Google Play",
    computer:
      "¿Estás en un ordenador? Abre la página de Play e instálala en tu teléfono desde allí.",
    creditsTitle: "Créditos",
    catalogue: "Los datos y las imágenes de películas, series y personas vienen de TMDB.",
    otherSources:
      "Los demás datos e imágenes del catálogo vienen de AniList, Steam, Open Library, iNaturalist, Wikidata y Wikimedia Commons.",
    dataTitle: "Tus datos",
    privacy: "Política de privacidad",
    deleteAccount: "Eliminar tu cuenta",
  },
  "pt-BR": {
    title: "Sobre",
    what: "Classifique o que quiser em níveis, ou pegue a lista de outra pessoa e organize do seu jeito. Classificar uma lista não precisa de conta.",
    app: "App para Android",
    appBody:
      "Crie, classifique e compartilhe listas no celular ou tablet. Suas listas funcionam offline. Entre com o Google e elas serão as mesmas aqui e no app. No Galaxy Z Flip, você pode adicionar o app à tela externa com o Good Lock da Samsung e ver suas listas por lá.",
    get: "Disponível no Google Play",
    computer: "Está no computador? Abra a página do Play e instale o app no seu celular por lá.",
    creditsTitle: "Créditos",
    catalogue: "Os dados e as imagens de filmes, séries e pessoas vêm do TMDB.",
    otherSources:
      "Os outros dados e imagens do catálogo vêm de AniList, Steam, Open Library, iNaturalist, Wikidata e Wikimedia Commons.",
    dataTitle: "Seus dados",
    privacy: "Política de privacidade",
    deleteAccount: "Excluir sua conta",
  },
  de: {
    title: "Über",
    what: "Ordne alles in Stufen ein, oder nimm die Liste von jemand anderem und ordne sie auf deine Art. Zum Einordnen einer Liste brauchst du kein Konto.",
    app: "Android-App",
    appBody:
      "Erstelle, ordne und teile Listen auf Handy oder Tablet. Deine Listen funktionieren offline. Melde dich mit Google an, dann sind sie hier und in der App gleich. Auf dem Galaxy Z Flip kannst du die App mit Good Lock von Samsung zum Coverdisplay hinzufügen und deine Listen dort ansehen.",
    get: "Bei Google Play laden",
    computer: "Am Computer? Öffne die Play-Seite und installiere die App von dort auf dein Handy.",
    creditsTitle: "Danksagung",
    catalogue: "Die Angaben und Bilder zu Filmen, Serien und Menschen kommen von TMDB.",
    otherSources:
      "Weitere Angaben und Bilder im Katalog kommen von AniList, Steam, Open Library, iNaturalist, Wikidata und Wikimedia Commons.",
    dataTitle: "Deine Daten",
    privacy: "Datenschutzerklärung",
    deleteAccount: "Dein Konto löschen",
  },
  fr: {
    title: "À propos",
    what: "Classez n’importe quoi par rangs, ou prenez la liste de quelqu’un d’autre et classez-la à votre façon. Classer une liste ne demande aucun compte.",
    app: "Application Android",
    appBody:
      "Créez, classez et partagez vos listes sur téléphone ou tablette. Elles fonctionnent hors ligne. Connectez-vous avec Google pour les retrouver ici et dans l’application. Sur le Galaxy Z Flip, vous pouvez ajouter l’application à l’écran externe avec Good Lock de Samsung et y parcourir vos listes.",
    get: "Disponible sur Google Play",
    computer:
      "Sur un ordinateur ? Ouvrez la page Play et installez l’application sur votre téléphone depuis là.",
    creditsTitle: "Crédits",
    catalogue: "Les informations et les images des films, séries et personnes viennent de TMDB.",
    otherSources:
      "Les autres informations et images du catalogue viennent de AniList, Steam, Open Library, iNaturalist, Wikidata et Wikimedia Commons.",
    dataTitle: "Vos données",
    privacy: "Politique de confidentialité",
    deleteAccount: "Supprimer votre compte",
  },
  pl: {
    title: "O stronie",
    what: "Oceniaj cokolwiek, układając w poziomy, albo weź cudzą listę i ułóż ją po swojemu. Do oceniania listy konto nie jest potrzebne.",
    app: "Aplikacja na Androida",
    appBody:
      "Twórz, układaj i udostępniaj listy na telefonie lub tablecie. Listy działają offline. Zaloguj się przez Google, a będą takie same tutaj i w aplikacji. Na Galaxy Z Flip możesz dodać aplikację do ekranu zewnętrznego za pomocą Good Lock od Samsunga i przeglądać tam swoje listy.",
    get: "Pobierz z Google Play",
    computer:
      "Jesteś przy komputerze? Otwórz stronę w Google Play i zainstaluj aplikację na telefonie stamtąd.",
    creditsTitle: "Podziękowania",
    catalogue: "Dane i obrazy filmów, seriali i ludzi pochodzą z TMDB.",
    otherSources:
      "Pozostałe dane i obrazy w katalogu pochodzą z AniList, Steam, Open Library, iNaturalist, Wikidata i Wikimedia Commons.",
    dataTitle: "Twoje dane",
    privacy: "Polityka prywatności",
    deleteAccount: "Usuń swoje konto",
  },
  tr: {
    title: "Hakkında",
    what: "Her şeyi seviyelere ayırarak sıralayın ya da başkasının listesini alıp kendinizce sıralayın. Bir listeyi sıralamak için hesap gerekmez.",
    app: "Android uygulaması",
    appBody:
      "Telefonunuzda veya tabletinizde listeler oluşturun, sıralayın ve paylaşın. Listeleriniz çevrimdışı çalışır. Google ile oturum açın, listeleriniz burada ve uygulamada aynı olsun. Galaxy Z Flip’te uygulamayı Samsung’un Good Lock uygulamasıyla kapak ekranına ekleyip listelerinize orada göz atabilirsiniz.",
    get: "Google Play’den edinin",
    computer:
      "Bilgisayarda mısınız? Play sayfasını açın ve uygulamayı oradan telefonunuza yükleyin.",
    creditsTitle: "Teşekkür",
    catalogue: "Film, dizi ve kişilerin bilgileri ile görselleri TMDB’den gelir.",
    otherSources:
      "Katalogdaki diğer bilgiler ve görseller şu kaynaklardan gelir: AniList, Steam, Open Library, iNaturalist, Wikidata ve Wikimedia Commons.",
    dataTitle: "Verileriniz",
    privacy: "Gizlilik politikası",
    deleteAccount: "Hesabınızı silin",
  },
  ja: {
    title: "このサイトについて",
    what: "なんでもティアに分けてランク付けできます。ほかの人のリストを自分流に並べることも。ランク付けにアカウントは要りません。",
    app: "Androidアプリ",
    appBody:
      "スマホやタブレットでリストを作り、ランク付けして共有できます。リストはオフラインでも使えます。Googleでログインすると、サイトとアプリで同じリストを使えます。Galaxy Z Flipでは、SamsungのGood Lockを使ってアプリをカバー画面に追加し、そこでリストを見られます。",
    get: "Google Play で手に入れよう",
    computer:
      "パソコンをお使いですか？Playのページを開いて、そこからスマホにインストールしてください。",
    creditsTitle: "クレジット",
    catalogue: "映画、ドラマ、人物の情報と画像は TMDB から取得しています。",
    otherSources:
      "カタログのそのほかの情報と画像は AniList、Steam、Open Library、iNaturalist、Wikidata、Wikimedia Commons から取得しています。",
    dataTitle: "あなたのデータ",
    privacy: "プライバシーポリシー",
    deleteAccount: "アカウントを削除する",
  },
  ar: {
    title: "حول الموقع",
    what: "رتّب أي شيء في مستويات، أو خذ قائمة شخص آخر ورتّبها بطريقتك. ترتيب قائمة لا يحتاج إلى حساب.",
    app: "تطبيق Android",
    appBody:
      "أنشئ القوائم ورتّبها وشاركها من هاتفك أو جهازك اللوحي. تعمل قوائمك دون اتصال. سجّل الدخول عبر Google لتكون قوائمك نفسها هنا وفي التطبيق. على Galaxy Z Flip يمكنك إضافة التطبيق إلى الشاشة الخارجية باستخدام Good Lock من Samsung وتصفّح قوائمك هناك.",
    get: "احصل عليه من Google Play",
    computer: "هل تستخدم حاسوبًا؟ افتح صفحة Play وثبّت التطبيق على هاتفك من هناك.",
    creditsTitle: "شكر وتقدير",
    catalogue: "تأتي تفاصيل وصور الأفلام والمسلسلات والأشخاص من TMDB.",
    otherSources:
      "أما بقية المعلومات والصور في الفهرس فتأتي من AniList وSteam وOpen Library وiNaturalist وWikidata وWikimedia Commons.",
    dataTitle: "بياناتك",
    privacy: "سياسة الخصوصية",
    deleteAccount: "حذف حسابك",
  },
};
