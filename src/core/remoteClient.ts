import { HandFrame, PlayableGameView, RoomState } from '../types';

type FrameListener = (frame: HandFrame) => void;
type RoomListener = (room: RoomState | null) => void;
type PhoneStatusListener = (connected: boolean) => void;
type ErrorListener = (msg: string) => void;

class MotionRemoteClient {
  private ws: WebSocket | null = null;
  private clientId = '';
  private roomState: RoomState | null = null;
  private phoneConnected = false;
  private lastPairHostCode: string | null = null;
  private lastPairPhoneCode: string | null = null;
  private lastRoomSession: { code: string; name: string } | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;

  private frameListeners = new Set<FrameListener>();
  private roomListeners = new Set<RoomListener>();
  private phoneListeners = new Set<PhoneStatusListener>();
  private errorListeners = new Set<ErrorListener>();
  private pairJoinResolver: ((ok: boolean, msg?: string) => void) | null = null;
  private pendingCheckResolvers = new Map<
    string,
    (res: { exists: boolean; playerCount: number }) => void
  >();

  getWsUrl(): string {
    if (typeof window === 'undefined') return 'ws://localhost:3001/ws';
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    return `${proto}://${window.location.host}/ws`;
  }

  getClientId(): string {
    return this.clientId;
  }

  getRoomState(): RoomState | null {
    return this.roomState;
  }

  isPhoneConnected(): boolean {
    return this.phoneConnected;
  }

  async ensureConnected(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.getWsUrl());
      this.ws = ws;

      const timeout = window.setTimeout(() => {
        ws.close();
        reject(new Error('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (กรุณารัน npm run server)'));
      }, 3500);

      ws.onopen = () => {
        window.clearTimeout(timeout);
        this.reconnectAttempts = 0;
        resolve();
      };

      ws.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (กรุณารัน npm run server)'));
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg.type === 'welcome') {
            this.clientId = msg.clientId;
          } else if (msg.type === 'hand_frame' && msg.frame) {
            this.frameListeners.forEach((cb) => cb(msg.frame as HandFrame));
          } else if (msg.type === 'phone_connected') {
            this.phoneConnected = true;
            this.phoneListeners.forEach((cb) => cb(true));
          } else if (msg.type === 'phone_disconnected') {
            this.phoneConnected = false;
            this.phoneListeners.forEach((cb) => cb(false));
          } else if (msg.type === 'room_check_result') {
            const resolver = this.pendingCheckResolvers.get(String(msg.code));
            if (resolver) {
              this.pendingCheckResolvers.delete(String(msg.code));
              resolver({
                exists: Boolean(msg.exists),
                playerCount: Number(msg.playerCount || 0),
              });
            }
          } else if (msg.type === 'room_state') {
            this.roomState = msg.room as RoomState;
            this.roomListeners.forEach((cb) => cb(this.roomState));
          } else if (msg.type === 'pair_connected') {
            this.pairJoinResolver?.(true);
            this.pairJoinResolver = null;
          } else if (msg.type === 'pair_error') {
            this.pairJoinResolver?.(false, msg.message);
            this.pairJoinResolver = null;
            this.errorListeners.forEach((cb) => cb(msg.message));
          } else if (msg.type === 'room_error') {
            this.errorListeners.forEach((cb) => cb(msg.message));
          }
        } catch {
          // Ignore malformed packets
        }
      };

      ws.onclose = () => {
        this.ws = null;
        this.phoneConnected = false;
        this.phoneListeners.forEach((cb) => cb(false));
        this.scheduleAutoReconnect();
      };
    });
  }

  private scheduleAutoReconnect(): void {
    const hasSession = Boolean(
      this.lastPairHostCode || this.lastPairPhoneCode || this.lastRoomSession
    );
    if (!hasSession || this.reconnectAttempts >= 5 || this.reconnectTimer !== null) {
      return;
    }
    this.reconnectAttempts += 1;
    const delayMs = 1400 * this.reconnectAttempts;
    this.reconnectTimer = window.setTimeout(async () => {
      this.reconnectTimer = null;
      try {
        await this.ensureConnected();
        if (this.lastPairHostCode) {
          this.send({ type: 'pair_host', code: this.lastPairHostCode });
        }
        if (this.lastPairPhoneCode) {
          this.send({ type: 'pair_phone', code: this.lastPairPhoneCode });
        }
        if (this.lastRoomSession) {
          this.send({
            type: 'room_join',
            code: this.lastRoomSession.code,
            name: this.lastRoomSession.name,
          });
        }
      } catch {
        this.scheduleAutoReconnect();
      }
    }, delayMs);
  }

  private send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  // ===== Phone Companion =====
  async hostPhonePair(code: string): Promise<void> {
    this.lastPairHostCode = code;
    await this.ensureConnected();
    this.send({ type: 'pair_host', code });
  }

  async joinPhonePair(code: string): Promise<void> {
    this.lastPairPhoneCode = code;
    await this.ensureConnected();
    return new Promise((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        this.pairJoinResolver = null;
        reject(new Error('หมดเวลาเชื่อมต่อกับคอมพิวเตอร์ (ตรวจสอบว่าเปิดหน้าสแกน QR ค้างไว้)'));
      }, 4000);

      this.pairJoinResolver = (ok, msg) => {
        window.clearTimeout(timeout);
        if (ok) resolve();
        else reject(new Error(msg || 'ไม่พบรหัสจับคู่นี้บนหน้าจอคอม'));
      };

      this.send({ type: 'pair_phone', code });
    });
  }

  sendHandFrame(frame: HandFrame): void {
    this.send({ type: 'hand_frame', frame });
  }

  onRemoteHandFrame(cb: FrameListener): () => void {
    this.frameListeners.add(cb);
    return () => this.frameListeners.delete(cb);
  }

  onPhoneStatus(cb: PhoneStatusListener): () => void {
    this.phoneListeners.add(cb);
    return () => this.phoneListeners.delete(cb);
  }

  // ===== Multiplayer Room =====
  async checkRoom(code: string): Promise<{ exists: boolean; playerCount: number }> {
    await this.ensureConnected();
    return new Promise((resolve) => {
      const clean = code.trim();
      const timeout = window.setTimeout(() => {
        this.pendingCheckResolvers.delete(clean);
        resolve({ exists: false, playerCount: 0 });
      }, 3000);
      this.pendingCheckResolvers.set(clean, (res) => {
        window.clearTimeout(timeout);
        resolve(res);
      });
      this.send({ type: 'room_check', code: clean });
    });
  }

  async createRoom(
    name: string,
    game: PlayableGameView,
    preferredCode?: string
  ): Promise<void> {
    if (preferredCode) {
      this.lastRoomSession = { code: preferredCode, name };
    }
    await this.ensureConnected();
    this.send({ type: 'room_create', name, game, code: preferredCode });
  }

  async joinRoom(code: string, name: string): Promise<void> {
    this.lastRoomSession = { code, name };
    await this.ensureConnected();
    this.send({ type: 'room_join', code, name });
  }

  selectRoomGame(game: PlayableGameView): void {
    this.send({ type: 'room_select_game', game });
  }

  startRoom(): void {
    this.send({ type: 'room_start' });
  }

  sendScore(score: number, finished: boolean): void {
    this.send({ type: 'room_score', score, finished });
  }

  rematchRoom(): void {
    this.send({ type: 'room_rematch' });
  }

  leaveRoom(): void {
    this.lastRoomSession = null;
    this.send({ type: 'room_leave' });
    this.roomState = null;
    this.roomListeners.forEach((cb) => cb(null));
  }

  onRoomUpdate(cb: RoomListener): () => void {
    this.roomListeners.add(cb);
    return () => this.roomListeners.delete(cb);
  }

  onError(cb: ErrorListener): () => void {
    this.errorListeners.add(cb);
    return () => this.errorListeners.delete(cb);
  }
}

export const motionRemote = new MotionRemoteClient();
