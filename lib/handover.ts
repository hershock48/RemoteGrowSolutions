/**
 * The passcode the consultant typed for a new facility, held in this tab's
 * memory from the press of Create facility to the screen that follows, so
 * that screen can show it once (components/HandOver.tsx), and so a refused
 * form gets it back. It is never written to storage, never put in an address
 * and never sent back by the server, which stores only its scrypt hash. A
 * reload forgets it. Browser code only: on the server it would be shared by
 * every request.
 */

let held: { slug: string; passcode: string } | null = null;

export function holdPasscode(slug: string, passcode: string): void {
  held = passcode ? { slug, passcode } : null;
}

/** The held passcode, for this sign-in name only when one is given. */
export function heldPasscode(slug?: string): string | null {
  if (!held || (slug !== undefined && held.slug !== slug)) return null;
  return held.passcode;
}

export function forgetPasscode(): void {
  held = null;
}

/*
 * A passcode to read out on the phone: two plain words and three digits,
 * "cedar-otter-427". Easy to say and to type on a phone, no letters that look
 * alike, and about nine million of them, behind a sign-in that counts wrong
 * tries.
 */
const WORDS = [
  "amber", "apple", "aspen", "badger", "basil", "beacon", "birch", "bison", "bloom", "brook",
  "cabin", "canyon", "cedar", "cello", "clover", "comet", "copper", "coral", "cotton", "crane",
  "creek", "daisy", "delta", "dune", "eagle", "ember", "falcon", "fern", "field", "forest",
  "flint", "fox", "frost", "garnet", "ginger", "glade", "granite", "grove", "harbor", "hazel",
  "heron", "hickory", "honey", "indigo", "iris", "jasper", "juniper", "kettle", "lagoon", "lantern",
  "lark", "laurel", "lemon", "lilac", "linen", "lotus", "magpie", "maple", "marble", "meadow",
  "mesa", "mint", "moose", "nutmeg", "oak", "ocean", "olive", "orchid", "otter", "pebble",
  "pepper", "pine", "plum", "pond", "poppy", "prairie", "quail", "quartz", "raven", "reed",
  "ridge", "river", "robin", "saffron", "sage", "sierra", "slate", "sparrow", "spruce", "summit",
  "thyme", "tide", "timber", "trail", "tulip", "valley", "violet", "walnut", "willow", "wren",
];

/** `random` returns a number in [0, 1); the browser's crypto by default. */
export function makePasscode(random: () => number = cryptoRandom): string {
  const at = (n: number) => Math.floor(random() * n) % n;
  const i = at(WORDS.length);
  // Never the same word twice: the second is drawn from the other 99.
  const j = (i + 1 + at(WORDS.length - 1)) % WORDS.length;
  return `${WORDS[i]}-${WORDS[j]}-${100 + at(900)}`;
}

function cryptoRandom(): number {
  const n = new Uint32Array(1);
  globalThis.crypto.getRandomValues(n);
  return n[0] / 4294967296;
}
