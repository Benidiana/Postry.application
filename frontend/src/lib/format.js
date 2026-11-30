const map = (text, upper, lower, digit) =>
  [...text].map((ch) => {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90) return String.fromCodePoint(upper + c - 65);
    if (c >= 97 && c <= 122) return String.fromCodePoint(lower + c - 97);
    if (digit && c >= 48 && c <= 57) return String.fromCodePoint(digit + c - 48);
    return ch;
  }).join("");

// Unicode styled text: works on platforms that don't support markdown (LinkedIn, X).
export const FORMATTERS = {
  bold: (t) => map(t, 0x1d5d4, 0x1d5ee, 0x1d7ec),
  italic: (t) => map(t, 0x1d608, 0x1d622),
};

export function applyToSelection(el, value, fn) {
  const { selectionStart: s, selectionEnd: e } = el;
  if (s === e) return null;
  return value.slice(0, s) + fn(value.slice(s, e)) + value.slice(e);
}
