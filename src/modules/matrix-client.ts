/**
 * Embedded Matrix Chat Client & Bridge for Mesh Browser.
 * Integrates directly with Matrix Homeservers using native matrix-rust-sdk,
 * enabling real-time sync, bidirectional thread messaging, space/room hierarchy, and DMs.
 */

import { ledger } from './provenance-ledger';
import {
  nativeMatrixConnect,
  nativeMatrixGetJoinedRooms,
  nativeMatrixOnMessage,
  nativeMatrixSendMessage,
  nativeMatrixTestServer,
  NativeMatrixRoomDto,
} from './native-bridge';

export interface MatrixMessage {
  id: string;
  sender: string;
  senderDisplayName?: string;
  content: string;
  timestamp: number;
  formattedTime: string;
  roomId?: string;
  roomName?: string;
  isBot?: boolean;
  in_reply_to?: string;
  thread_root_id?: string;
  is_thread_reply?: boolean;
}

export interface MatrixChannel {
  id: string; // Room ID, alias, or MXID for DMs
  name: string;
  alias?: string;
  spaceId?: string;
  isDm?: boolean;
  dmUserId?: string;
  avatarEmoji?: string;
  topic?: string;
  unreadCount?: number;
  lastMessage?: string;
  lastMessageTime?: string;
}

export interface MatrixSpace {
  id: string;
  name: string;
  icon: string;
  description?: string;
  channelIds: string[];
}

export interface MatrixConfig {
  homeserverUrl: string;
  userId: string;
  accessToken: string;
  roomId: string;
  isConnected: boolean;
}

const STORAGE_KEY_MATRIX = 'mesh_matrix_config_v3';
const STORAGE_KEY_FRIENDLY_NAMES = 'mesh_matrix_friendly_names_v1';
const STORAGE_KEY_CACHED_ROOMS = 'mesh_matrix_cached_rooms_v1';

class MatrixBridge {
  private config: MatrixConfig = {
    homeserverUrl: 'https://matrix.org',
    userId: '',
    accessToken: '',
    roomId: '',
    isConnected: false,
  };

  private activeChannelId: string = '';
  private customFriendlyNames: Map<string, string> = new Map();
  private senderDisplayNames: Map<string, string> = new Map();

  private spaces: MatrixSpace[] = [
    {
      id: 'space-joined',
      name: 'Joined Rooms',
      icon: '🌐',
      description: 'Synchronized rooms from your Matrix homeserver.',
      channelIds: [],
    },
  ];

  private channels: Map<string, MatrixChannel> = new Map();
  private messages: MatrixMessage[] = [];

  private lastTestStatus: string = 'Homeserver unverified. Click "Test Connection" to check connectivity.';
  private listeners: Array<(msgs: MatrixMessage[]) => void> = [];
  private unlistenNative: (() => void) | null = null;
  private isConnecting: boolean = false;
  private isSyncingRooms: boolean = false;

  constructor() {
    this.loadConfig();
    this.loadCachedRooms();
    this.setupNativeSync();
  }

  public getConfig(): MatrixConfig {
    return { ...this.config };
  }

  public getLastTestStatus(): string {
    return this.lastTestStatus;
  }

  public getActiveChannelId(): string {
    return this.activeChannelId;
  }

  public setActiveChannelId(channelId: string): void {
    if (this.channels.has(channelId)) {
      this.activeChannelId = channelId;
      const ch = this.channels.get(channelId);
      if (ch) ch.unreadCount = 0;
      this.notify();
    }
  }

  public getActiveChannel(): MatrixChannel {
    const ch = this.channels.get(this.activeChannelId);
    if (ch) return ch;
    if (this.channels.size > 0) {
      const first = this.channels.values().next().value;
      if (first) return first;
    }
    return {
      id: this.activeChannelId || 'no-channel',
      name: this.activeChannelId ? this.getFriendlyChannelName(this.activeChannelId) : 'No Joined Rooms',
      avatarEmoji: '💬',
      topic: 'Connect to your homeserver to view joined rooms and conversations.',
    };
  }

  public getSpaces(): MatrixSpace[] {
    return [...this.spaces];
  }

  public getChannelsForSpace(spaceId: string): MatrixChannel[] {
    const space = this.spaces.find((s) => s.id === spaceId);
    if (!space) return [];
    return space.channelIds
      .map((id) => this.channels.get(id))
      .filter((c): c is MatrixChannel => Boolean(c));
  }

  public getDirectMessages(): MatrixChannel[] {
    return Array.from(this.channels.values()).filter((c) => c.isDm);
  }

  public getAllChannels(): MatrixChannel[] {
    return Array.from(this.channels.values());
  }

  public getChannel(id: string): MatrixChannel | undefined {
    return this.channels.get(id);
  }

  public getSpaceForChannel(channelId: string): MatrixSpace | undefined {
    return this.spaces.find((s) => s.channelIds.includes(channelId));
  }

  /**
   * Resolves a human-friendly display name for a room, channel, or DM.
   */
  public getFriendlyChannelName(channelId?: string): string {
    const id = channelId || this.activeChannelId;
    if (!id) return 'General Chat';

    // 1. User custom friendly name override
    if (this.customFriendlyNames.has(id)) {
      return this.customFriendlyNames.get(id)!;
    }

    // 2. Pre-registered channel name from server or sync
    const ch = this.channels.get(id);
    if (ch && ch.name && ch.name !== ch.id && !ch.name.startsWith('!') && !ch.name.startsWith('@')) {
      return ch.name;
    }

    // 3. Matrix room alias like #room-name:server.org
    if (id.startsWith('#')) {
      const bare = id.slice(1).split(':')[0];
      return bare
        .split(/[-_.]/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }

    // 5. Matrix DM MXID like @alice:server.org
    if (id.startsWith('@')) {
      const bare = id.slice(1).split(':')[0];
      return bare
        .split(/[-_.]/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }

    // 6. Matrix room ID like !someroom:server.org
    if (id.startsWith('!')) {
      const bare = id.slice(1).split(':')[0];
      if (bare.length > 20) {
        return `Room (${bare.slice(0, 8)})`;
      }
      return bare
        .split(/[-_.]/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }

    return id;
  }

  /**
   * Resolves a clean, elegant handle badge (e.g. "#mesh-consensus" or "@operator")
   */
  public getCleanHandle(channelId?: string): string {
    const id = channelId || this.activeChannelId;
    if (!id) return '';
    const ch = this.channels.get(id);
    if (ch?.alias && ch.alias.startsWith('#') && !ch.alias.includes(':')) {
      return ch.alias;
    }
    if (id.startsWith('#')) {
      return '#' + id.slice(1).split(':')[0];
    }
    if (id.startsWith('@')) {
      return '@' + id.slice(1).split(':')[0];
    }
    if (id.startsWith('!')) {
      const bare = id.slice(1).split(':')[0];
      return bare.length > 18 ? '#' + bare.slice(0, 8) : '#' + bare;
    }
    return id;
  }

  /**
   * Resolves a friendly display name for message authors.
   */
  public resolveSenderDisplayName(senderId: string): string {
    if (this.senderDisplayNames.has(senderId)) {
      return this.senderDisplayNames.get(senderId)!;
    }
    if (senderId === this.config.userId && this.config.userId) {
      return 'You (Operator)';
    }
    if (senderId.startsWith('@')) {
      const bare = senderId.slice(1).split(':')[0];
      return bare
        .split(/[-_.]/)
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
    return senderId;
  }

  /**
   * Allows setting a human-friendly name for any channel/room ID.
   */
  public setCustomFriendlyName(roomId: string, friendlyName: string): void {
    const trimmed = friendlyName.trim();
    if (!trimmed) return;
    this.customFriendlyNames.set(roomId, trimmed);
    const ch = this.channels.get(roomId);
    if (ch) {
      ch.name = trimmed;
    }
    try {
      const obj: Record<string, string> = {};
      this.customFriendlyNames.forEach((v, k) => { obj[k] = v; });
      localStorage.setItem(STORAGE_KEY_FRIENDLY_NAMES, JSON.stringify(obj));
    } catch (e) {
      console.warn('Failed to persist friendly names', e);
    }
    this.notify();
  }

  public getCustomFriendlyNames(): Record<string, string> {
    const obj: Record<string, string> = {};
    this.customFriendlyNames.forEach((v, k) => { obj[k] = v; });
    return obj;
  }

  public updateConfig(newConfig: Partial<MatrixConfig>): void {
    this.config = { ...this.config, ...newConfig };
    this.saveConfig();

    if (this.config.roomId && !this.channels.has(this.config.roomId)) {
      const friendlyName = this.getFriendlyChannelName(this.config.roomId);
      this.channels.set(this.config.roomId, {
        id: this.config.roomId,
        name: friendlyName,
        alias: this.getCleanHandle(this.config.roomId),
        spaceId: 'space-joined',
        avatarEmoji: '💬',
        topic: 'Custom Matrix Room from Configuration',
        unreadCount: 0,
      });
      if (!this.spaces[0].channelIds.includes(this.config.roomId)) {
        this.spaces[0].channelIds.push(this.config.roomId);
      }
    }

    ledger.record({
      type: 'org.halfm.matrix.config.updated',
      resource: `matrix://${this.config.homeserverUrl}`,
      action: 'update_matrix_config',
      participant: 'human',
      participantId: this.config.userId || 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { homeserver: this.config.homeserverUrl, room: this.config.roomId },
    });

    if (this.config.homeserverUrl && this.config.userId && this.config.accessToken) {
      this.reconnect();
    }
  }

  private setupNativeSync() {
    if (this.unlistenNative) {
      this.unlistenNative();
    }

    this.unlistenNative = nativeMatrixOnMessage((dto: any) => {
      // Check if message already exists
      const existing = this.messages.find((m) => m.id === dto.id);
      if (existing) return;

      const targetRoomId = dto.room_id || this.activeChannelId;

      if (dto.sender && dto.sender_display_name) {
        this.senderDisplayNames.set(dto.sender, dto.sender_display_name);
      }

      const friendlyRoomName = dto.room_name || this.getFriendlyChannelName(targetRoomId);

      const newMsg: MatrixMessage = {
        id: dto.id,
        sender: dto.sender,
        senderDisplayName: dto.sender_display_name || this.resolveSenderDisplayName(dto.sender),
        content: dto.content,
        timestamp: dto.timestamp || Date.now(),
        formattedTime: dto.formatted_time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        roomId: targetRoomId,
        roomName: friendlyRoomName,
        isBot: dto.sender.toLowerCase().includes('bot') || dto.sender.toLowerCase().includes('agent'),
        in_reply_to: dto.in_reply_to,
        thread_root_id: dto.thread_root_id,
        is_thread_reply: dto.is_thread_reply,
      };

      this.messages.push(newMsg);

      // Update channel metadata
      let ch = this.channels.get(targetRoomId);
      if (!ch) {
        // Register dynamically discovered room
        ch = {
          id: targetRoomId,
          name: friendlyRoomName,
          alias: this.getCleanHandle(targetRoomId),
          spaceId: 'space-joined',
          avatarEmoji: '💬',
          unreadCount: 0,
        };
        this.channels.set(targetRoomId, ch);
        const joinedSpace = this.spaces.find((s) => s.id === 'space-joined');
        if (joinedSpace && !joinedSpace.channelIds.includes(targetRoomId)) {
          joinedSpace.channelIds.push(targetRoomId);
        }
        this.saveCachedRooms();
      } else if (dto.room_name && (!ch.name || ch.name === ch.id)) {
        ch.name = dto.room_name;
      }
      ch.lastMessage = newMsg.content;
      ch.lastMessageTime = newMsg.formattedTime;
      if (targetRoomId !== this.activeChannelId) {
        ch.unreadCount = (ch.unreadCount || 0) + 1;
      }

      this.notify();

      ledger.record({
        type: 'org.halfm.matrix.message.received',
        resource: `matrix://${this.config.homeserverUrl}/${targetRoomId}`,
        action: 'receive_message',
        participant: 'agent',
        participantId: dto.sender,
        consentBasis: 'explicit_user_action',
        metadata: {
          messageId: dto.id,
          roomId: targetRoomId,
          isThread: dto.is_thread_reply,
          threadRoot: dto.thread_root_id,
        },
      });
    });

    // Auto connect if credentials exist
    if (this.config.homeserverUrl && this.config.userId && this.config.accessToken) {
      this.reconnect();
    } else {
      this.syncJoinedRooms().catch(() => {});
    }
  }

  public async syncJoinedRooms(): Promise<NativeMatrixRoomDto[]> {
    if (this.isSyncingRooms) return [];
    this.isSyncingRooms = true;
    try {
      const rooms = await nativeMatrixGetJoinedRooms();
      if (rooms && rooms.length > 0) {
        for (const r of rooms) {
          const existing = this.channels.get(r.room_id);
          const isDm = r.is_direct || (r.direct_targets && r.direct_targets.length > 0);
          const friendly = r.display_name || r.canonical_alias || r.room_id;
          const ch: MatrixChannel = {
            id: r.room_id,
            name: friendly,
            alias: r.canonical_alias || undefined,
            spaceId: isDm ? undefined : 'space-joined',
            isDm,
            dmUserId: isDm ? (r.direct_targets[0] || r.display_name) : undefined,
            avatarEmoji: isDm ? '👤' : (r.is_space ? '🪐' : '💬'),
            topic: r.topic || undefined,
            unreadCount: existing ? existing.unreadCount : 0,
            lastMessage: existing ? existing.lastMessage : undefined,
            lastMessageTime: existing ? existing.lastMessageTime : undefined,
          };
          this.channels.set(r.room_id, ch);
        }

        const roomIds = Array.from(this.channels.values())
          .filter((c) => !c.isDm)
          .map((c) => c.id);

        const joinedSpace = this.spaces.find((s) => s.id === 'space-joined');
        if (joinedSpace) {
          joinedSpace.channelIds = roomIds;
        }

        if (!this.activeChannelId || !this.channels.has(this.activeChannelId)) {
          if (this.config.roomId && this.channels.has(this.config.roomId)) {
            this.activeChannelId = this.config.roomId;
          } else if (roomIds.length > 0) {
            this.activeChannelId = roomIds[0];
          } else if (this.channels.size > 0) {
            this.activeChannelId = this.channels.keys().next().value || '';
          }
        }

        this.saveCachedRooms();
        this.notify();
      }
      return rooms;
    } catch (e) {
      console.warn('[MatrixClient] syncJoinedRooms error:', e);
      return [];
    } finally {
      this.isSyncingRooms = false;
    }
  }

  private saveCachedRooms() {
    try {
      const cached = Array.from(this.channels.values());
      localStorage.setItem(STORAGE_KEY_CACHED_ROOMS, JSON.stringify(cached));
    } catch (e) {
      console.warn('Failed to cache matrix rooms', e);
    }
  }

  private loadCachedRooms() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_CACHED_ROOMS);
      if (raw) {
        const list: MatrixChannel[] = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) {
          this.channels.clear();
          const roomIds: string[] = [];
          for (const ch of list) {
            this.channels.set(ch.id, ch);
            if (!ch.isDm) {
              roomIds.push(ch.id);
            }
          }
          const sp = this.spaces.find((s) => s.id === 'space-joined');
          if (sp) sp.channelIds = roomIds;
          if (!this.activeChannelId && list.length > 0) {
            this.activeChannelId = list[0].id;
          }
        }
      }
    } catch (e) {
      console.warn('Failed to load cached matrix rooms', e);
    }
  }

  public async reconnect(): Promise<void> {
    if (this.isConnecting) return;
    this.isConnecting = true;

    try {
      const res = await nativeMatrixConnect(
        this.config.homeserverUrl,
        this.config.userId,
        this.config.accessToken,
        this.config.roomId || this.activeChannelId
      );
      this.config.isConnected = true;
      this.lastTestStatus = `✓ Native matrix-rust-sdk connected: ${res}`;
      this.saveConfig();
      await this.syncJoinedRooms();
    } catch (err: any) {
      this.config.isConnected = false;
      this.lastTestStatus = `Native connection failed: ${err.message || String(err)}`;
    } finally {
      this.isConnecting = false;
      this.notify();
    }
  }

  public async testConnection(): Promise<{ ok: boolean; message: string; versions?: string[] }> {
    if (!this.config.homeserverUrl) {
      this.lastTestStatus = 'Error: Homeserver URL is required.';
      return { ok: false, message: this.lastTestStatus };
    }

    try {
      const data = await nativeMatrixTestServer(this.config.homeserverUrl);
      if (!data || !data.versions) {
        throw new Error('No versions returned from homeserver');
      }

      const versions = (data.versions || []) as string[];
      this.config.isConnected = true;
      this.lastTestStatus = `✓ Connected! Matrix server supports versions: ${versions.slice(-3).join(', ')}`;
      this.saveConfig();

      if (this.config.userId && this.config.accessToken) {
        await this.reconnect();
      }

      return { ok: true, message: this.lastTestStatus, versions };
    } catch (err: any) {
      this.config.isConnected = false;
      this.lastTestStatus = `Connection failed: ${err.message || String(err)}`;
      this.saveConfig();
      return { ok: false, message: this.lastTestStatus };
    }
  }

  public getMessages(channelId?: string): MatrixMessage[] {
    const target = channelId || this.activeChannelId;
    if (!target) return [...this.messages];
    return this.messages.filter((m) => !m.roomId || m.roomId === target);
  }

  public getAllMessages(): MatrixMessage[] {
    return [...this.messages];
  }

  public clearMessages(channelId?: string): void {
    const target = channelId || this.activeChannelId;
    if (target) {
      this.messages = this.messages.filter((m) => m.roomId && m.roomId !== target);
    } else {
      this.messages = [];
    }
    this.notify();
  }

  public async sendMessage(content: string, threadRootId?: string, targetChannelId?: string): Promise<MatrixMessage> {
    const now = Date.now();
    const tempId = `m-${now}-${Math.random().toString(36).slice(2, 7)}`;
    const destinationRoom = targetChannelId || this.activeChannelId || this.config.roomId || '#antigravity-mesh:matrix.org';

    const msg: MatrixMessage = {
      id: tempId,
      sender: this.config.userId || '@operator:matrix.org',
      content,
      timestamp: now,
      formattedTime: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      roomId: destinationRoom,
      isBot: false,
      thread_root_id: threadRootId,
      is_thread_reply: !!threadRootId,
    };

    this.messages.push(msg);

    // Update channel snippet
    const ch = this.channels.get(destinationRoom);
    if (ch) {
      ch.lastMessage = content;
      ch.lastMessageTime = msg.formattedTime;
    }

    this.notify();

    // Log to HAL-fm Provenance Ledger
    ledger.record({
      type: 'org.halfm.matrix.message.sent',
      resource: `matrix://${this.config.homeserverUrl.replace(/^https?:\/\//, '')}/${destinationRoom}`,
      action: 'post_message',
      participant: 'human',
      participantId: this.config.userId || 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { bodyLength: content.length, messageId: tempId, threadRootId, roomId: destinationRoom },
    });

    if (this.config.accessToken && this.config.homeserverUrl) {
      try {
        const liveEventId = await nativeMatrixSendMessage(
          destinationRoom,
          content,
          threadRootId
        );
        msg.id = liveEventId;
      } catch (e) {
        console.warn('Native Matrix send error:', e);
      }
    }

    return msg;
  }

  public subscribe(cb: (msgs: MatrixMessage[]) => void): () => void {
    this.listeners.push(cb);
    cb(this.getMessages());
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  private notify() {
    const list = this.getMessages();
    for (const l of this.listeners) l(list);
  }

  private saveConfig() {
    try {
      localStorage.setItem(STORAGE_KEY_MATRIX, JSON.stringify(this.config));
    } catch (e) {
      console.warn('Failed to save matrix config', e);
    }
  }

  private loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_MATRIX);
      if (raw) {
        this.config = { ...this.config, ...JSON.parse(raw) };
        if (this.config.roomId && !this.channels.has(this.config.roomId)) {
          const friendly = this.getFriendlyChannelName(this.config.roomId);
          this.channels.set(this.config.roomId, {
            id: this.config.roomId,
            name: friendly,
            alias: this.getCleanHandle(this.config.roomId),
            spaceId: 'space-joined',
            avatarEmoji: '💬',
            topic: 'Matrix Default Room',
            unreadCount: 0,
          });
          this.spaces[0].channelIds.unshift(this.config.roomId);
          this.activeChannelId = this.config.roomId;
        }
      }

      // Load custom friendly names overrides
      const rawFriendly = localStorage.getItem(STORAGE_KEY_FRIENDLY_NAMES);
      if (rawFriendly) {
        try {
          const parsed = JSON.parse(rawFriendly);
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string') {
              this.customFriendlyNames.set(k, v);
              const ch = this.channels.get(k);
              if (ch) ch.name = v;
            }
          }
        } catch {}
      }
    } catch (e) {
      console.warn('Failed to load matrix config', e);
    }
  }
}

export const matrixBridge = new MatrixBridge();
