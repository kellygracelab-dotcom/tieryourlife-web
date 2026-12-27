import {
  keepLocale,
  LINK_LOCALE_PARAM,
  LOCALE_NAMES,
  LOCALE_PARAM,
  type Locale,
} from "../../lib/locale";
import { localeOfHome } from "../../lib/homePath";
import { forgetTabLanguage } from "../../lib/linkLanguage";
import { type KeyValueStore, localStorageStore } from "../../lib/storage";
import { availableLocales, currentLocale, strings } from "../../strings";
import { Icon } from "../../ui/Icon";
import { onRadioKeys, radioTabIndex } from "../../ui/radioKeys";

/**
 * The texts are copied into several modules as they load, so a new language
 * takes a fresh load of the page; it opens in the language just kept. A
 * device that keeps nothing gets the language in the address instead, or
 * the reload would come back in the old one. A link's own language (`?hl=`)
 * leaves the address: it would win over the one just chosen. So does a home
 * page of its own (`/uk`), which gives way to the plain one.
 */
export function keepAndReload(
  locale: Locale,
  store: KeyValueStore = localStorageStore,
  go: (address: string | null) => void = (address) =>
    address === null ? window.location.reload() : window.location.replace(address),
): void {
  forgetTabLanguage();
  const address = new URL(window.location.href);
  const home = localeOfHome(address.pathname) !== null;
  const linked = home || address.searchParams.has(LINK_LOCALE_PARAM);
  if (home) address.pathname = "/";
  address.searchParams.delete(LINK_LOCALE_PARAM);
  if (keepLocale(store, locale)) return go(linked ? address.toString() : null);
  address.searchParams.set(LOCALE_PARAM, locale);
  go(address.toString());
}

interface LanguageCardProps {
  locales?: readonly Locale[];
  current?: Locale;
  choose?: (locale: Locale) => void;
}

/**
 * The languages the site can speak, each under its own name: a radio each, one
 * Tab stop. Named by the heading whose id is given: the card's, or a sheet's.
 */
export function LanguageChoice({
  labelledBy,
  locales = availableLocales(),
  current = currentLocale(),
  choose = (locale) => keepAndReload(locale),
}: LanguageCardProps & { labelledBy: string }) {
  return (
    // One Tab stop: the arrows go from language to language, and Space or Enter takes one.
    // oxlint-disable-next-line jsx-a11y/interactive-supports-focus -- the radios inside take the focus, one Tab stop for the group
    <div
      className="settings__languages"
      role="radiogroup"
      aria-labelledby={labelledBy}
      onKeyDown={(event) => onRadioKeys(event, false)}
    >
      {locales.map((locale) => (
        <button
          key={locale}
          type="button"
          role="radio"
          aria-checked={locale === current}
          tabIndex={radioTabIndex(
            locale === current,
            locale === locales[0],
            !locales.includes(current),
          )}
          className="settings__language"
          lang={locale}
          onClick={() => {
            if (locale !== current) choose(locale);
          }}
        >
          <span>{LOCALE_NAMES[locale]}</span>
          {locale === current && <Icon name="check" className="settings__language-check" />}
        </button>
      ))}
    </div>
  );
}

/**
 * The languages as a card of their own. With one language there is nothing
 * to choose, and the card is not there at all.
 */
export function LanguageCard(props: LanguageCardProps) {
  const { locales = availableLocales() } = props;
  if (locales.length < 2) return null;
  return (
    <section className="settings__card" aria-labelledby="language-title">
      <h2 id="language-title" className="section-label">
        {strings.settings.languageTitle}
      </h2>
      <LanguageChoice {...props} labelledBy="language-title" />
    </section>
  );
}
