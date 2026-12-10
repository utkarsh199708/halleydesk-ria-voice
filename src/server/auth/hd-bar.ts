/* The Halley Desk top bar: what it shows to one signed-in person (docs/halley-desk-sign-in.md, section 10).

   Built from the person's own shared sign-in session, at every request, and from the HD_HOME_URL settings.
   Only the products the person has are in it: a product they do not have is not in the data at all, so it
   cannot reach the page. The web app writes the markup of the shared design from this (web-src/js/live/topbar.js). */
import { HD_PRODUCT, HD_PRODUCTS, type HdBarSettings, type HdProduct } from './hd-sso.js';

/** the names the bar gives the products; the same in every product */
export const PRODUCT_NAMES: Record<HdProduct, string> = {
  renewals: 'Ria Renewals',
  'ria-voice': 'Ria Voice',
  solutionai: 'SolutionAI',
  ria: 'Ria',
  'reconmate-runs': 'Reconmate Runs',
  'reconmate-payouts': 'Reconmate Payouts',
};

export interface BarItem { id: HdProduct; name: string; url: string | null; current: boolean }
export interface Bar {
  /** the home page, or null when HD_HOME_URL is not set: then the mark is plain text and the list has no Home */
  home: string | null;
  /** the name of this product, for the switcher's button */
  currentName: string;
  items: BarItem[];
  name: string;
  tenant: string;
  /** the sign-out form: where it posts, and the form token it carries */
  signOut: { action: string; field: string; token: string };
}

export const SIGN_OUT_ACTION = '/auth/hd/logout';
export const SIGN_OUT_FIELD = 'csrf';

export function buildBar(o: {
  /** the `products` claim as last accepted for the session */
  products: readonly unknown[];
  name: string;
  /** the tenant alias */
  tenant: string;
  settings: HdBarSettings;
  formToken: string;
}): Bar {
  const held = new Set(o.products);
  // this product is always held: the session would not exist without it
  held.add(HD_PRODUCT);
  return {
    home: o.settings.home ?? null,
    currentName: PRODUCT_NAMES[HD_PRODUCT],
    items: HD_PRODUCTS.filter((p) => held.has(p)).map((p) => ({ id: p, name: PRODUCT_NAMES[p], url: o.settings.products[p] ?? null, current: p === HD_PRODUCT })),
    name: o.name,
    tenant: o.settings.tenantName ?? o.tenant,
    signOut: { action: SIGN_OUT_ACTION, field: SIGN_OUT_FIELD, token: o.formToken },
  };
}
