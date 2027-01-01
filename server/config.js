'use strict';

/**
 * Settings of this installation, from the environment (.env.example lists them all).
 *
 * PUBLIC_BUILD is on unless somebody turns it off: only the game's own, original content. With
 * PUBLIC_BUILD=off (a friends' server) the host of a private lobby also gets the packs that lie in
 * friends-pack/ on the server with one click. That folder is never part of a public build
 * (scripts/build-public.js leaves it out and refuses to finish if anything from it got in).
 */
const off = (v) => /^(0|off|false|no)$/i.test(String(v || ''));

module.exports = {
  get PUBLIC_BUILD() { return !off(process.env.PUBLIC_BUILD); },
  /** Where copyright and other complaints go: shown in the Terms of Use. */
  get CONTACT_EMAIL() { return String(process.env.CONTACT_EMAIL || '').trim(); },
};
