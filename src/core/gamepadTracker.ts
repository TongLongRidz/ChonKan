import { nativeCaf, nativeRaf } from './pauseState';
import { HandFrame, SingleHandData } from '../types';

type FrameListener = (frame: HandFrame) => void;

export const GAMEPAD_BUTTON_OPTIONS: { index: number; label: string }[] = [
  { index: 7, label: 'R2 / RT (ค่าเริ่มต้น)' },
  { index: 5, label: 'R1 / RB' },
  { index: 4, label: 'L1 / LB' },
  { index: 6, label: 'L2 / LT' },
  { index: 0, label: 'Cross (X) / A' },
  { index: 1, label: 'Circle (O) / B' },
];

interface MinimalHIDDevice {
  vendorId: number;
  productId: number;
  productName: string;
  opened: boolean;
  collections?: { usagePage?: number; usage?: number }[];
  open: () => Promise<void>;
  sendReport: (reportId: number, data: BufferSource) => Promise<void>;
  receiveFeatureReport: (reportId: number) => Promise<DataView>;
  addEventListener: (
    type: 'inputreport',
    listener: (ev: { data: DataView; reportId: number }) => void
  ) => void;
}

interface NavigatorWithHID {
  hid?: {
    getDevices: () => Promise<MinimalHIDDevice[]>;
    addEventListener?: (
      type: 'disconnect',
      listener: (ev: { device: MinimalHIDDevice }) => void
    ) => void;
    requestDevice: (opts: {
      filters: {
        vendorId?: number;
        productId?: number;
        usagePage?: number;
        usage?: number;
      }[];
    }) => Promise<MinimalHIDDevice[]>;
  };
}

/**
 * Web Gamepad + WebHID Gyro Controller Tracker.
 *
 * - Supports real 6-axis Gyroscope + Accelerometer via WebHID for:
 *   - PS5 DualSense / DualSense Edge (USB & Bluetooth — wakes report 0x31 via feature report 0x05)
 *   - PS4 DualShock 4 (USB & Bluetooth — wakes report 0x11 via feature report 0x02)
 *   - Nintendo Switch Pro / 8BitDo Switch mode (enables IMU via subcommands 0x40 & 0x03)
 * - Falls back seamlessly to analog sticks for standard USB/Bluetooth gamepads.
 * - Uses configurable action/shoot button (default: R1 / button 5).
 * - Press Triangle/Y (button 3) or Options/Start (button 9) to recenter gyro aim.
 */
class GamepadTracker {
  private rafId: number | null = null;
  private listeners = new Set<FrameListener>();
  private actionButtonIndex = 7; // Default R2 / RT
  private cursorX = 0;
  private cursorY = 0;
  private cursor2X = 0;
  private cursor2Y = 0;
  private simulatedScale = 0.14;
  private connectedName = '';

  // WebHID real gyro state
  private hidDevice: MinimalHIDDevice | null = null;
  private hidListenerAttached = new WeakSet<MinimalHIDDevice>();
  private autoReconnectPromise: Promise<boolean> | null = null;
  private gyroConnected = false;
  private gyroAimX = 0;
  private gyroAimY = 0;
  private gyroPitchRad = 0;
  private gyroYawRad = 0;
  private gyroAccelPeak = 0;
  private lastHidTime = 0;
  private hidReportCount = 0;
  private lastReportMeta = '';
  private lastGyroRaw = { gx: 0, gy: 0, gz: 0 };
  private lastMappedGyro = { yaw: 0, pitch: 0, roll: 0 };
  private gripOrientation: 'vertical-pistol' | 'horizontal' = 'vertical-pistol';
  private hidTouchpadPressed = false;
  private switchPacketNum = 0;

  setGripOrientation(mode: 'vertical-pistol' | 'horizontal'): void {
    if (this.gripOrientation !== mode) {
      this.gripOrientation = mode;
      this.recenterGyro();
    }
  }

  setActionButton(buttonIndex: number): void {
    this.actionButtonIndex = buttonIndex;
  }

  getActionButton(): number {
    return this.actionButtonIndex;
  }

  getActionButtonShortLabel(): string {
    const map: Record<number, string> = {
      5: 'R1',
      7: 'R2',
      4: 'L1',
      6: 'L2',
      0: 'X / A',
      1: 'O / B',
    };
    return map[this.actionButtonIndex] ?? 'R2';
  }

  isGyroHIDConnected(): boolean {
    return this.gyroConnected && this.hidReportCount > 0;
  }

  getHIDProductName(): string {
    return this.hidDevice?.productName ?? '';
  }

  getConnectedName(): string {
    return this.connectedName;
  }

  getGyroDebugText(): string {
    if (!this.gyroConnected) return '';
    const { gx, gy, gz } = this.lastGyroRaw;
    return `${this.lastReportMeta || 'รอข้อมูล...'} · packets:${this.hidReportCount} · G(${gx.toFixed(1)}, ${gy.toFixed(1)}, ${gz.toFixed(1)})`;
  }

  recenterGyro(): void {
    this.gyroAimX = 0;
    this.gyroAimY = 0;
    this.gyroPitchRad = 0;
    this.cursorX = 0;
    this.cursorY = 0;
  }

  onFrame(cb: FrameListener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /**
   * Opens browser WebHID picker and sends controller-specific IMU wake-up commands.
   * Must be called from a user click event.
   */
  async connectGyroHID(): Promise<string> {
    const nav = navigator as unknown as NavigatorWithHID;
    if (!nav.hid) {
      throw new Error('เบราว์เซอร์นี้ไม่รองรับ WebHID (กรุณาใช้ Chrome หรือ Edge)');
    }

    const devices = await nav.hid.requestDevice({
      filters: [
        { vendorId: 0x054c, productId: 0x0ce6 }, // Sony DualSense (PS5)
        { vendorId: 0x054c, productId: 0x0df2 }, // Sony DualSense Edge
        { vendorId: 0x054c, productId: 0x09cc }, // Sony DualShock 4 v2
        { vendorId: 0x054c, productId: 0x05c4 }, // Sony DualShock 4 v1
        { vendorId: 0x057e, productId: 0x2009 }, // Nintendo Switch Pro Controller
        { usagePage: 0x01, usage: 0x05 }, // Any generic HID Gamepad
      ],
    });

    if (!devices || devices.length === 0) {
      throw new Error('ไม่ได้เลือกจอย');
    }

    const dev =
      devices.find((d) =>
        d.collections?.some((c) => c.usagePage === 0x01 && c.usage === 0x05)
      ) ?? devices[0];
    await this.attachHIDDevice(dev);
    return dev.productName || 'Gyro Controller';
  }

  /**
   * Automatically re-attaches a previously granted WebHID controller (no browser prompt).
   */
  async tryAutoReconnectHID(): Promise<boolean> {
    if (this.gyroConnected && this.hidReportCount > 0 && this.hidDevice?.opened) {
      return true;
    }
    if (this.autoReconnectPromise) return this.autoReconnectPromise;
    const nav = navigator as unknown as NavigatorWithHID;
    if (!nav.hid?.getDevices) return false;
    this.autoReconnectPromise = (async () => {
      try {
        const devices = await nav.hid!.getDevices();
        const isGamepadCollection = (d: MinimalHIDDevice) =>
          !d.collections ||
          d.collections.some((c) => c.usagePage === 0x01 && c.usage === 0x05);
        const target =
          devices.find(
            (d) =>
              (d.vendorId === 0x054c || d.vendorId === 0x057e) &&
              isGamepadCollection(d)
          ) ??
          devices.find(isGamepadCollection) ??
          devices[0];
        if (!target) return false;
        await this.attachHIDDevice(target);
        return true;
      } catch {
        return false;
      } finally {
        this.autoReconnectPromise = null;
      }
    })();
    return this.autoReconnectPromise;
  }

  private async attachHIDDevice(dev: MinimalHIDDevice): Promise<void> {
    if (!dev.opened) {
      try {
        await dev.open();
      } catch {
        // Already opening/opened by a concurrent StrictMode mount
      }
    }

    // Wake up IMU over Bluetooth / Switch Pro
    await this.wakeControllerIMU(dev);

    this.hidDevice = dev;
    this.recenterGyro();
    this.lastHidTime = performance.now();

    const nav = navigator as unknown as NavigatorWithHID;
    nav.hid?.addEventListener?.('disconnect', (ev) => {
      if (ev.device === this.hidDevice) {
        this.gyroConnected = false;
        this.hidDevice = null;
        this.hidReportCount = 0;
      }
    });

    if (!this.hidListenerAttached.has(dev)) {
      this.hidListenerAttached.add(dev);
      this.hidReportCount = 0;
      dev.addEventListener('inputreport', (ev) => {
        this.gyroConnected = true;
        this.handleHIDReport(dev, ev.data, ev.reportId);
      });
    }
  }

  private async wakeControllerIMU(dev: MinimalHIDDevice): Promise<void> {
    try {
      if (dev.vendorId === 0x054c) {
        // Sony DualSense (0x0ce6 / 0x0df2) Bluetooth requires reading feature report 0x05
        // Sony DualShock 4 (0x09cc / 0x05c4) Bluetooth requires reading feature report 0x02
        const isDualSense = dev.productId === 0x0ce6 || dev.productId === 0x0df2;
        await dev.receiveFeatureReport(isDualSense ? 0x05 : 0x02);
      } else if (dev.vendorId === 0x057e) {
        // Nintendo Switch Pro / Joy-Con: send subcommand 0x40 (Enable IMU) and 0x03 0x30 (Full report mode)
        const sendSwitchSubcmd = async (subcmd: number, arg: number) => {
          const buf = new Uint8Array(12);
          buf[0] = this.switchPacketNum++ & 0x0f;
          // Rumble neutral bytes 1..8
          buf[1] = 0x00;
          buf[2] = 0x01;
          buf[3] = 0x40;
          buf[4] = 0x40;
          buf[5] = 0x00;
          buf[6] = 0x01;
          buf[7] = 0x40;
          buf[8] = 0x40;
          buf[9] = subcmd;
          buf[10] = arg;
          await dev.sendReport(0x01, buf);
        };
        await sendSwitchSubcmd(0x40, 0x01); // Enable 6-axis IMU
        await sendSwitchSubcmd(0x03, 0x30); // Standard full report 60Hz with IMU
      }
    } catch {
      // Non-fatal: USB DualSense/DS4 already streams IMU without needing feature report
    }
  }

  private handleHIDReport(
    dev: MinimalHIDDevice,
    data: DataView,
    reportId: number
  ): void {
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.002, (now - this.lastHidTime) / 1000));
    this.lastHidTime = now;
    this.hidReportCount += 1;
    this.lastReportMeta = `0x${reportId.toString(16)} (${data.byteLength}B)`;

    let gx = 0;
    let gy = 0;
    let gz = 0;
    let ax = 0;
    let ay = 0;
    let az = 0;

    if (dev.vendorId === 0x054c) {
      const isDualSense = dev.productId === 0x0ce6 || dev.productId === 0x0df2;
      const offset = isDualSense
        ? reportId === 0x31
          ? 16
          : 15
        : reportId === 0x11
          ? 14
          : 12;
      if (data.byteLength >= offset + 12) {
        gx = data.getInt16(offset, true) / 1024;
        gy = data.getInt16(offset + 2, true) / 1024;
        gz = data.getInt16(offset + 4, true) / 1024;
        ax = data.getInt16(offset + 6, true) / 8192;
        ay = data.getInt16(offset + 8, true) / 8192;
        az = data.getInt16(offset + 10, true) / 8192;
      }

      // Read DS4 / DualSense center Touchpad click directly from HID report
      if (isDualSense) {
        const btnByteIdx = reportId === 0x31 ? 10 : 9;
        if (data.byteLength > btnByteIdx) {
          this.hidTouchpadPressed = Boolean(data.getUint8(btnByteIdx) & 0x02);
        }
      } else {
        const btnByteIdx = reportId === 0x11 ? 8 : 6;
        if (data.byteLength > btnByteIdx) {
          this.hidTouchpadPressed = Boolean(data.getUint8(btnByteIdx) & 0x02);
        }
      }
    } else if (dev.vendorId === 0x057e && reportId === 0x30 && data.byteLength >= 25) {
      // Nintendo Switch Pro standard report 0x30: IMU sample 0 starts at byte 12
      ax = data.getInt16(12, true) / 4096;
      ay = data.getInt16(14, true) / 4096;
      az = data.getInt16(16, true) / 4096;
      // Switch Pro axes: gx = roll, gy = pitch, gz = yaw
      const rawRoll = data.getInt16(18, true) / 1024;
      const rawPitch = data.getInt16(20, true) / 1024;
      const rawYaw = data.getInt16(22, true) / 1024;
      gx = rawPitch;
      gy = rawYaw;
      gz = rawRoll;
    }

    this.lastGyroRaw = { gx, gy, gz };

    // Map IMU axes according to active grip orientation:
    // - 'horizontal' (Bowling): normal flat grip (touchpad UP, lightbar FORWARD) -> yaw=gy, pitch=gx, roll=gz
    // - 'vertical-pistol' (default): upright grip (right grip TOP, R1/R2 FORWARD) -> yaw=gx, pitch=-gy, roll=gz
    const yawRate =
      this.gripOrientation === 'horizontal'
        ? Math.abs(gy) > 0.06
          ? gy
          : 0
        : Math.abs(gx) > 0.06
          ? gx
          : 0;
    const pitchRate =
      this.gripOrientation === 'horizontal'
        ? Math.abs(gx) > 0.06
          ? gx
          : 0
        : Math.abs(gy) > 0.06
          ? -gy
          : 0;
    const rollRate = Math.abs(gz) > 0.06 ? gz : 0;
    this.lastMappedGyro = { yaw: yawRate, pitch: pitchRate, roll: rollRate };

    // Vertical pistol aiming games use wide range (-3.5..3.5) so overshooting the edge returns 1:1 to center.
    // Horizontal swing games (Bowling) clamp to (-1.1..1.1) so big arm swings don't wind up off-lane.
    const aimLimit = this.gripOrientation === 'horizontal' ? 1.1 : 3.5;
    this.gyroAimX = clamp(this.gyroAimX - yawRate * dt * 2.5, -aimLimit, aimLimit);
    this.gyroAimY = clamp(this.gyroAimY + pitchRate * dt * 2.5, -aimLimit, aimLimit);
    this.gyroPitchRad = clamp(this.gyroPitchRad + pitchRate * dt * 0.9, -0.45, 0.55);
    this.gyroYawRad = clamp(rollRate * 0.2, -0.45, 0.45);

    const accelMag = Math.max(0, Math.abs(Math.hypot(ax, ay, az) - 1.0));
    const swingBurst = accelMag + Math.hypot(gx, gy, gz) * 0.25;
    this.gyroAccelPeak = Math.max(this.gyroAccelPeak * 0.84, swingBurst);
  }

  start(): void {
    if (this.rafId !== null) return;
    void this.tryAutoReconnectHID();
    this.loop();
  }

  stop(force = false): void {
    // Only stop the polling loop when no active component is listening (unless forced on game exit)
    if (!force && this.listeners.size > 0) return;
    if (force) {
      this.listeners.clear();
    }
    if (this.rafId !== null) {
      nativeCaf(this.rafId);
      this.rafId = null;
    }
  }

  private loop = (): void => {
    this.rafId = nativeRaf(this.loop);
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;

    const pads = navigator.getGamepads();
    const connectedPads = pads.filter((p): p is Gamepad => Boolean(p && p.connected));
    const pad = connectedPads[0];
    const pad2 = connectedPads[1];
    const now = performance.now();

    if (!pad && !this.gyroConnected) {
      this.connectedName = '';
      return;
    }

    this.connectedName = pad?.id || this.hidDevice?.productName || 'Gamepad';

    const dz = (v: number) => (Math.abs(v) < 0.12 ? 0 : v);
    const lx = pad ? dz(pad.axes[0] ?? 0) : 0;
    const ly = pad ? dz(pad.axes[1] ?? 0) : 0;
    const rx = pad ? dz(pad.axes[2] ?? 0) : 0;
    const ry = pad ? dz(pad.axes[3] ?? 0) : 0;

    // Recenter gyro with Triangle/Y (button 3). Options/Start (9) is reserved for the pause menu.
    if (pad && pad.buttons[3]?.pressed) {
      this.recenterGyro();
    }

    const actionBtn = pad?.buttons[this.actionButtonIndex];
    const isActionPressed = Boolean(
      actionBtn && (actionBtn.pressed || actionBtn.value > 0.35)
    );
    const r2Btn = pad?.buttons[7];
    const analogTrigger = r2Btn
      ? clamp(r2Btn.value || (r2Btn.pressed ? 1 : 0), 0, 1)
      : 0;
    const touchpadPressed = Boolean(
      pad?.buttons[17]?.pressed || this.hidTouchpadPressed
    );
    const circlePressed = Boolean(pad?.buttons[1]?.pressed);
    const rawRx = pad?.axes[2] ?? 0;
    const rawRy = pad?.axes[3] ?? 0;

    let aimX = 0;
    let aimY = 0;
    let handPitchRad = 0;
    let handYawRad = 0;

    const usingLiveGyro = this.gyroConnected && this.hidReportCount > 0;

    if (usingLiveGyro) {
      this.gyroAimX = clamp(this.gyroAimX + lx * 0.035, -3.5, 3.5);
      this.gyroAimY = clamp(this.gyroAimY - ly * 0.035, -3.5, 3.5);
      aimX = this.gyroAimX;
      aimY = this.gyroAimY;
      handPitchRad = this.gyroPitchRad;
      handYawRad = this.gyroYawRad;

      const targetScale = clamp(0.12 + this.gyroAccelPeak * 0.1, 0.1, 0.38);
      this.simulatedScale += (targetScale - this.simulatedScale) * 0.45;
      this.gyroAccelPeak *= 0.8;
    } else {
      this.cursorX = clamp(this.cursorX + lx * 0.045, -1, 1);
      this.cursorY = clamp(this.cursorY - ly * 0.045, -1, 1);
      aimX = clamp(this.cursorX + rx * 0.25, -1, 1);
      aimY = clamp(this.cursorY - ry * 0.25, -1, 1);
      handPitchRad = clamp(-ry * 0.35 + 0.08, -0.35, 0.45);
      handYawRad = clamp(rx * 0.3, -0.35, 0.35);

      const forwardThrust = Math.max(0, -ry) * 0.16;
      const targetScale = isActionPressed ? 0.12 + forwardThrust : 0.18 + forwardThrust;
      this.simulatedScale += (targetScale - this.simulatedScale) * 0.45;
    }

    const singleHand: SingleHandData = {
      landmarks: [],
      palmCenter: { x: aimX, y: aimY },
      pinchDistance: isActionPressed ? 0.03 : 0.3,
      isPinching: isActionPressed,
      handOpenness: isActionPressed ? 0.6 : 1.7,
      isFist: isActionPressed,
      isFingerGun: true,
      isTriggerPulled: isActionPressed,
      handScale: this.simulatedScale,
      handPitchRad,
      handYawRad,
    };

    const hands: SingleHandData[] = [singleHand];

    // Second connected Gamepad -> P2 hand for 2-player PvP (Tennis / Ping Pong / Badminton)
    if (pad2) {
      const lx2 = dz(pad2.axes[0] ?? 0);
      const ly2 = dz(pad2.axes[1] ?? 0);
      const rx2 = dz(pad2.axes[2] ?? 0);
      const ry2 = dz(pad2.axes[3] ?? 0);
      this.cursor2X = clamp(this.cursor2X + lx2 * 0.048, -1, 1);
      this.cursor2Y = clamp(this.cursor2Y - ly2 * 0.048, -1, 1);
      const btn2 = pad2.buttons[this.actionButtonIndex];
      const act2 = Boolean(btn2 && (btn2.pressed || btn2.value > 0.35));
      hands.push({
        landmarks: [],
        palmCenter: {
          x: clamp(this.cursor2X + rx2 * 0.25, -1, 1),
          y: clamp(this.cursor2Y - ry2 * 0.25, -1, 1),
        },
        pinchDistance: act2 ? 0.03 : 0.3,
        isPinching: act2,
        handOpenness: act2 ? 0.6 : 1.7,
        isFist: act2,
        isFingerGun: true,
        isTriggerPulled: act2,
        handScale: 0.16,
        handPitchRad: clamp(-ry2 * 0.35 + 0.08, -0.35, 0.45),
        handYawRad: clamp(rx2 * 0.3, -0.35, 0.35),
      });
    }

    const frame: HandFrame = {
      timestamp: now,
      detected: true,
      ...singleHand,
      analogTrigger,
      touchpadPressed,
      circlePressed,
      rightStick: { x: rawRx, y: rawRy },
      gyroRate: usingLiveGyro
        ? {
            x: this.lastMappedGyro.yaw,
            y: this.lastMappedGyro.pitch,
            z: this.lastMappedGyro.roll,
          }
        : undefined,
      hands,
    };

    this.listeners.forEach((cb) => cb(frame));
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const sharedGamepadTracker = new GamepadTracker();
