const WORDS = "apple bird blue book bridge camel cedar city cloud coral crown desert eagle field flower forest garden gold green hill honey jasmine lake lemon lion mango maple marble meadow moon mountain ocean olive orange pearl pine planet quartz rain river robin rose ruby sand silver sky spring star stone storm summer sun tiger tower tulip valley violet water wheat wind winter yellow zebra".split(" ");

const pick = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

/** Easy to read out and type, but random: e.g. river-mango-4821 */
export function easyPassword(role: string) {
  const [a, b] = [WORDS[pick(WORDS.length)], WORDS[pick(WORDS.length)]];
  const digits = String(pick(10000)).padStart(4, "0");
  return role === "SUPER_ADMIN" ? `${a[0].toUpperCase()}${a.slice(1)}-${b}-${WORDS[pick(WORDS.length)]}-${digits}` : `${a}-${b}-${digits}`;
}
