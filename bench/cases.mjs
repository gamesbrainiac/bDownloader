// What is measured: loads, networks and setups. Sizes are in bytes.

const MB = 1_000_000;

const files = (count, size, name) => Array.from({ length: count }, (_, n) => ({ size, name: `${name}${n}.bin` }));

/** What is downloaded in one run. `large` is smaller where the network is slow: see README.md. */
export function load(name, network, quick) {
  const small = quick ? 20 : 1;
  const large = { fast: 5000, slow: 250, lossy: 100 }[network] * MB;
  switch (name) {
    case 'large':
      return files(1, large / small, 'large');
    case 'small':
      return files(1000 / small, 100_000, 'small');
    case 'mixed':
      return network === 'fast'
        ? [...files(1, 1000 * MB / small, 'big'), ...files(20 / (quick ? 4 : 1), 25 * MB / small, 'middle'), ...files(300 / small, MB, 'little')]
        : [...files(1, 100 * MB / small, 'big'), ...files(10 / (quick ? 5 : 1), 10 * MB / small, 'middle'), ...files(200 / small, 100_000, 'little')];
    default:
      throw new Error(`no load ${name}`);
  }
}

export const LOADS = ['large', 'small', 'mixed'];

/** `delay` is added to each round trip, in ms. `rate` is in Mbit/s, and `loss` in percent of the packets to the app. */
export const NETWORKS = {
  fast: {},
  slow: { delay: 50, rate: 100 },
  lossy: { delay: 20, rate: 100, loss: 1 },
};

/** The same number of connections for both, which is what bDownloader has at first. */
export const SAME = { atOnce: 3, perFile: 4 };

/**
 * Who runs, and with which settings. `null` is what the app has at first. bDownloader's are SAME, so it runs once. All
 * have their window, but `jdownloader-headless`, which is only in the first HEADLESS_ROUNDS rounds.
 */
export const ENTRIES = [
  { id: 'bdownloader', app: 'bdownloader', settings: SAME, headful: true },
  { id: 'jdownloader', app: 'jdownloader', settings: SAME, headful: true },
  { id: 'jdownloader-first-settings', app: 'jdownloader', settings: null, headful: true },
  { id: 'jdownloader-headless', app: 'jdownloader', settings: SAME, headful: false },
];
export const HEADLESS_ROUNDS = 3;

/** The screen that the windows are on, and their size where a program lets it be set: bDownloader's at first. */
export const SCREEN = '1100x800';
export const WINDOW = [900, 600];

/** The same for every app. A Java program takes a quarter of `memory` as its largest heap, unless it is told otherwise. */
export const LIMITS = { cpus: '0,1', memory: '2g' };
/** For the server and for what measures. */
export const OTHER_CPUS = '2,3';

/** Links in the list while the app does nothing. */
export const IDLE_LINKS = [0, 10_000];
/** Rounds in which that is measured: it takes long, and varies little. */
export const IDLE_ROUNDS = 3;
