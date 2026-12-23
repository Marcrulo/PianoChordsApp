// Web Worker: frame-wise chord labels with essentia.js (HPCP + ChordsDetection, major/minor triads).
// Runs off the main thread because the 2 MB WASM module is compiled synchronously.
import { EssentiaWASM } from 'essentia.js/dist/essentia-wasm.es.js';
import Essentia from 'essentia.js/dist/essentia.js-core.es.js';

export interface DetectRequest {
  samples: Float32Array;
  sampleRate: number;
}
export type DetectMessage =
  | { type: 'progress'; value: number }
  | { type: 'done'; labels: string[]; strengths: number[]; hopSec: number }
  | { type: 'error'; message: string };

const FRAME = 4096;
const HOP = 2048;

const post = (m: DetectMessage) => (self as unknown as Worker).postMessage(m);

self.onmessage = (ev: MessageEvent<DetectRequest>) => {
  try {
    const { samples, sampleRate } = ev.data;
    const e = new Essentia(EssentiaWASM);
    const frames = e.FrameGenerator(samples, FRAME, HOP);
    const pcps = new e.module.VectorVectorFloat();
    const n = frames.size();
    for (let i = 0; i < n; i++) {
      const w = e.Windowing(frames.get(i), true, FRAME, 'blackmanharris62');
      const sp = e.Spectrum(w.frame);
      const pk = e.SpectralPeaks(sp.spectrum, 0, 5000, 100, 40, 'magnitude', sampleRate);
      const h = e.HPCP(pk.frequencies, pk.magnitudes, true, 500, 8, 5000, false, 40, true, 'unitMax', 440, sampleRate, 12, 'cosine', 1);
      pcps.push_back(h.hpcp);
      if (i % 200 === 0) post({ type: 'progress', value: i / n });
    }
    const r = e.ChordsDetection(pcps, HOP, sampleRate, 1);
    const labels: string[] = [];
    const strengths: number[] = [];
    for (let i = 0; i < r.chords.size(); i++) {
      labels.push(r.chords.get(i));
      strengths.push(r.strength.get(i));
    }
    frames.delete?.();
    pcps.delete?.();
    post({ type: 'done', labels, strengths, hopSec: HOP / sampleRate });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
