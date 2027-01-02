// What the windows on the desktop say about a program: whether it is up, and what it waits at.
import { WAYS } from './apps/jd-window.mjs';

/**
 * Whether JDownloader works in this way: its API answers, and it has its main window, if the way is one with a window.
 * `windows` are [{ title, width, height, shown }].
 */
export const works = (way, answer, windows) =>
  answer === '200' && (WAYS[way].window === false || windows.some((w) => w.shown && w.title.startsWith('JDownloader') && w.width >= 400));

// Its main window, what Java puts inside each of its windows, and the desktop's own.
const EXPECTED = /^(JDownloader|Content window$|stalonetray$)/;

/** The windows that a program shows and should not, such as a question, by their titles; or nothing. */
export function waitsAt(windows) {
  const titles = [...new Set(windows.filter((w) => w.shown && w.title && !EXPECTED.test(w.title)).map((w) => w.title))];
  return titles.length ? `it shows the window${titles.length > 1 ? 's' : ''} ${titles.map((t) => `"${t}"`).join(', ')}` : '';
}
