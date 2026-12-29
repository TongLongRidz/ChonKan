import { nativeCaf, nativeRaf } from './pauseState';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { HandFrame, HandLandmark, SingleHandData } from '../types';

export interface IHandInputSource {
  start(videoEl: HTMLVideoElement): Promise<void>;
  stop(): void;
  onFrame(listener: (frame: HandFrame) => void): () => void;
  getStatus(): TrackerStatus;
}

export type TrackerStatus = 'idle' | 'loading' | 'ready' | 'error';

const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const PINCH_ENTER_THRESHOLD = 0.068;
const PINCH_EXIT_THRESHOLD = 0.095;
const FIST_ENTER_THRESHOLD = 1.05;
const FIST_EXIT_THRESHOLD = 1.28;

export class WebcamHandTracker implements IHandInputSource {
  private landmarker: HandLandmarker | null = null;
  private videoEl: HTMLVideoElement | null = null;
  private stream: MediaStream | null = null;
  private rafId: number | null = null;
  private lastVideoTime = -1;
  private listeners = new Set<(frame: HandFrame) => void>();
  private status: TrackerStatus = 'idle';
  private wasPinching = [false, false];
  private wasFist = [false, false];
  private startSessionId = 0;

  getStatus(): TrackerStatus {
    return this.status;
  }

  onFrame(listener: (frame: HandFrame) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async start(
    videoEl: HTMLVideoElement,
    facingMode: 'user' | 'environment' = 'user'
  ): Promise<void> {
    const sessionId = ++this.startSessionId;
    this.stopInternal();
    this.videoEl = videoEl;
    this.status = 'loading';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode,
          frameRate: { ideal: 30 },
        },
        audio: false,
      });

      if (sessionId !== this.startSessionId) {
        stream.getTracks().forEach((track) => track.stop());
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
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: HAND_MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.52,
          minHandPresenceConfidence: 0.52,
          minTrackingConfidence: 0.48,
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
    this.wasPinching = [false, false];
    this.wasFist = [false, false];
    this.status = 'idle';
  }

  private stopStreamOnly(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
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
      const frame = this.parseResult(result.landmarks ?? [], now);
      this.listeners.forEach((cb) => cb(frame));
    }

    this.rafId = nativeRaf(this.loop);
  };

  private parseSingleHand(
    rawLandmarks: HandLandmark[],
    slotIdx: number
  ): SingleHandData {
    const wrist = rawLandmarks[0];
    const thumbTip = rawLandmarks[4];
    const indexMcp = rawLandmarks[5];
    const indexPip = rawLandmarks[6];
    const indexTip = rawLandmarks[8];
    const middleMcp = rawLandmarks[9];
    const middleTip = rawLandmarks[12];
    const ringTip = rawLandmarks[16];
    const pinkyMcp = rawLandmarks[17];
    const pinkyTip = rawLandmarks[20];

    const rawCx = (wrist.x + indexMcp.x + middleMcp.x + pinkyMcp.x) / 4;
    const rawCy = (wrist.y + indexMcp.y + middleMcp.y + pinkyMcp.y) / 4;

    const palmCenter = {
      x: (0.5 - rawCx) * 2,
      y: (0.5 - rawCy) * 2,
    };

    const handScale = Math.hypot(
      middleMcp.x - wrist.x,
      middleMcp.y - wrist.y
    );

    const rawPinchDist = Math.hypot(
      thumbTip.x - indexTip.x,
      thumbTip.y - indexTip.y
    );
    const normalizedPinch =
      handScale > 0.02 ? rawPinchDist / (handScale * 2.2) : rawPinchDist;

    const prevPinch = this.wasPinching[slotIdx] ?? false;
    const isPinching = prevPinch
      ? normalizedPinch < PINCH_EXIT_THRESHOLD * 3.8
      : normalizedPinch < PINCH_ENTER_THRESHOLD * 3.8;
    this.wasPinching[slotIdx] = isPinching;

    // Fist detection (average distance of 4 fingertips to wrist)
    const tipIndices = [8, 12, 16, 20];
    let avgTipDist = 0;
    for (const idx of tipIndices) {
      const tip = rawLandmarks[idx];
      avgTipDist += Math.hypot(tip.x - wrist.x, tip.y - wrist.y);
    }
    avgTipDist /= tipIndices.length;
    const handOpenness = handScale > 0.02 ? avgTipDist / handScale : 1.6;
    const prevFist = this.wasFist[slotIdx] ?? false;
    const isFist = prevFist
      ? handOpenness < FIST_EXIT_THRESHOLD
      : handOpenness < FIST_ENTER_THRESHOLD;
    this.wasFist[slotIdx] = isFist;

    // Finger-gun pose for Air Rifle: ring & pinky curled
    const indexExt = Math.hypot(indexTip.x - wrist.x, indexTip.y - wrist.y) / Math.max(0.02, handScale);
    const middleExt = Math.hypot(middleTip.x - wrist.x, middleTip.y - wrist.y) / Math.max(0.02, handScale);
    const ringExt = Math.hypot(ringTip.x - wrist.x, ringTip.y - wrist.y) / Math.max(0.02, handScale);
    const pinkyExt = Math.hypot(pinkyTip.x - wrist.x, pinkyTip.y - wrist.y) / Math.max(0.02, handScale);
    const isFingerGun = indexExt > 1.05 && ringExt < 1.28 && pinkyExt < 1.24;

    // Trigger pull: EITHER thumb drops toward index PIP OR index finger curls inward to squeeze trigger!
    const thumbToIndexPip =
      Math.hypot(thumbTip.x - indexPip.x, thumbTip.y - indexPip.y) /
      Math.max(0.02, handScale);
    const indexTriggerSqueeze = isFingerGun && indexExt < 1.38 && middleExt < 1.25;
    const isTriggerPulled =
      (isFingerGun && thumbToIndexPip < 0.65) || indexTriggerSqueeze || (middleExt < 1.15 && isPinching);

    // Pitch & yaw from wrist -> pointer
    const pointerX = (indexTip.x + middleMcp.x) * 0.5;
    const pointerY = (indexTip.y + middleMcp.y) * 0.5;
    const pointerZ = (indexTip.z + middleMcp.z) * 0.5;

    const dx = -(pointerX - wrist.x);
    const dy = -(pointerY - wrist.y);
    const forwardDepth = Math.max(0.06, handScale * 1.15 - pointerZ * 0.8);

    const rawPitch = Math.atan2(dy, forwardDepth) - 0.45;
    const handPitchRad = Math.max(-0.45, Math.min(0.65, rawPitch * 0.65));
    const handYawRad = Math.max(
      -0.45,
      Math.min(0.45, Math.atan2(dx, forwardDepth) * 0.6)
    );

    return {
      landmarks: rawLandmarks,
      palmCenter,
      pinchDistance: normalizedPinch,
      isPinching,
      handOpenness,
      isFist,
      isFingerGun,
      isTriggerPulled,
      handScale,
      handPitchRad,
      handYawRad,
    };
  }

  private parseResult(
    allHands: HandLandmark[][],
    timestamp: number
  ): HandFrame {
    const valid = allHands.filter((h) => h && h.length >= 21);
    if (valid.length === 0) {
      this.wasPinching = [false, false];
      this.wasFist = [false, false];
      return {
        timestamp,
        detected: false,
        landmarks: [],
        palmCenter: { x: 0, y: 0 },
        pinchDistance: 1,
        isPinching: false,
        handOpenness: 1.8,
        isFist: false,
        isFingerGun: false,
        isTriggerPulled: false,
        handScale: 0,
        handPitchRad: 0,
        handYawRad: 0,
        hands: [],
      };
    }

    const parsedHands = valid
      .slice(0, 2)
      .map((lm, i) => this.parseSingleHand(lm, i));

    const primary = parsedHands[0];

    return {
      timestamp,
      detected: true,
      landmarks: primary.landmarks,
      palmCenter: primary.palmCenter,
      pinchDistance: primary.pinchDistance,
      isPinching: primary.isPinching,
      handOpenness: primary.handOpenness,
      isFist: primary.isFist,
      isFingerGun: primary.isFingerGun,
      isTriggerPulled: primary.isTriggerPulled,
      handScale: primary.handScale,
      handPitchRad: primary.handPitchRad,
      handYawRad: primary.handYawRad,
      hands: parsedHands,
    };
  }
}

export const sharedWebcamTracker = new WebcamHandTracker();
