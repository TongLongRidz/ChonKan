import { nativeCaf, nativeRaf } from './pauseState';
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { PoseFrame, PoseLandmark } from '../types';
import { TrackerStatus } from './handTracker';

const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

/**
 * Full-Body 33-point PoseLandmarker tracker for Hole in the Wall and Dance games.
 * Includes sessionId cancellation guard for React 18 StrictMode safety.
 */
class WebcamPoseTracker {
  private landmarker: PoseLandmarker | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private rafId: number | null = null;
  private lastVideoTime = -1;
  private listeners = new Set<(frame: PoseFrame) => void>();
  private status: TrackerStatus = 'idle';
  private startSessionId = 0;

  getStatus(): TrackerStatus {
    return this.status;
  }

  onFrame(cb: (frame: PoseFrame) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  async start(videoEl: HTMLVideoElement): Promise<void> {
    const sessionId = ++this.startSessionId;
    this.stopInternal();
    this.videoEl = videoEl;
    this.status = 'loading';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
          frameRate: { ideal: 30 },
        },
        audio: false,
      });

      if (sessionId !== this.startSessionId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.stream = stream;
      videoEl.srcObject = stream;

      try {
        await videoEl.play();
      } catch (playErr) {
        if (
          sessionId !== this.startSessionId ||
          (playErr instanceof DOMException && playErr.name === 'AbortError')
        ) {
          return;
        }
        throw playErr;
      }

      if (sessionId !== this.startSessionId) return;

      if (!this.landmarker) {
        const vision = await FilesetResolver.forVisionTasks(WASM_CDN);
        if (sessionId !== this.startSessionId) return;
        this.landmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: POSE_MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      }

      if (sessionId !== this.startSessionId) return;

      this.status = 'ready';
      this.lastVideoTime = -1;
      this.loop();
    } catch (err) {
      if (sessionId !== this.startSessionId) return;
      this.status = 'error';
      this.stopStreamOnly();
      throw err;
    }
  }

  stop(): void {
    this.startSessionId += 1;
    this.stopInternal();
  }

  private stopInternal(): void {
    if (this.rafId !== null) {
      nativeCaf(this.rafId);
      this.rafId = null;
    }
    this.stopStreamOnly();
    this.status = 'idle';
  }

  private stopStreamOnly(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
  }

  private loop = (): void => {
    if (!this.videoEl || !this.landmarker) return;
    const now = performance.now();
    if (
      this.videoEl.readyState >= 2 &&
      this.videoEl.currentTime !== this.lastVideoTime
    ) {
      this.lastVideoTime = this.videoEl.currentTime;
      const result = this.landmarker.detectForVideo(this.videoEl, now);
      const raw = result.landmarks?.[0] as PoseLandmark[] | undefined;
      const frame: PoseFrame =
        raw && raw.length >= 25
          ? { timestamp: now, detected: true, landmarks: raw }
          : { timestamp: now, detected: false, landmarks: [] };
      this.listeners.forEach((cb) => cb(frame));
    }
    this.rafId = nativeRaf(this.loop);
  };
}

export const sharedPoseTracker = new WebcamPoseTracker();
