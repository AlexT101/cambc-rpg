/**
 * Keys by where they sit, not by what they print. A letter or digit key reads as the key in its place on a US keyboard
 * (`KeyboardEvent.code`), so WASD walks and Q casts on AZERTY (ZQSD, A), QWERTZ, Dvorak, Cyrillic or Greek keyboards
 * alike, and 1 to 5 work where the number row types symbols unshifted. Every other key reads as it prints (`key`, in
 * lower case): the named keys (Escape, Enter, the arrows, space), and + and − for zoom, which AZERTY keeps elsewhere.
 * Every handler reads through `keyOf`, so the key a press adds is the key its release takes away.
 *
 * Labels go the other way: `keyName` names a letter key as this keyboard prints it, where the browser can say
 * (`navigator.keyboard.getLayoutMap`, Chromium only; elsewhere the US letter). `layoutReady` settles once it is known.
 */
export function keyOf(e: KeyboardEvent): string {
  const c = e.code;
  if (c.length === 4 && c.startsWith('Key')) return c[3].toLowerCase();
  if (c.length === 6 && c.startsWith('Digit')) return c[5];
  return e.key.toLowerCase();
}

let layout: ReadonlyMap<string, string> | null = null;

type LayoutKeyboard = { getLayoutMap?(): Promise<ReadonlyMap<string, string>> };

/** Settles once the keyboard's layout is read, or after 500 ms, or at once where the browser can't read it. */
export const layoutReady: Promise<void> = (async () => {
  const keyboard = (navigator as Navigator & { keyboard?: LayoutKeyboard }).keyboard;
  if (!keyboard?.getLayoutMap) return;
  try {
    const map = await Promise.race([keyboard.getLayoutMap(), new Promise<null>(r => setTimeout(() => r(null), 500))]);
    if (map) layout = map;
  } catch { /* not allowed here (a cross-origin frame): US letters */ }
})();

/** A key's label, upper case: a letter (a `keyOf` result) as this keyboard prints it in that place; anything else as is. */
export function keyName(k: string): string {
  const printed = /^[a-z]$/.test(k) ? layout?.get(`Key${k.toUpperCase()}`) : undefined;
  return (printed && printed.length === 1 ? printed : k).toUpperCase();
}

/** Whether each of `keys` (letters) prints on this keyboard as itself, as on a US one; true where the browser can't say. */
export function printsAsUS(keys: string): boolean {
  return [...keys].every(k => keyName(k) === k.toUpperCase());
}
