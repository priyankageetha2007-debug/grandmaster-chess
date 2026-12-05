/**
 * Socket.IO client wrapper for real-time online multiplayer rooms.
 */
export class MultiplayerClient {
  constructor({
    onRoomState,
    onColorAssigned,
    onConnectionChange,
  }) {
    this.onRoomState = onRoomState;
    this.onColorAssigned = onColorAssigned;
    this.onConnectionChange = onConnectionChange;

    this.socket = null;
    this.activeRoomId = null;
    this.playerColor = null;
    this.playerName = '';
  }

  _ensureSocket() {
    if (this.socket) return this.socket;
    if (typeof window.io !== 'function') {
      throw new Error('Socket.IO client library not loaded.');
    }

    this.socket = window.io({
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 800,
    });

    this.socket.on('connect', () => {
      this.onConnectionChange(true, 'connected');
      // Re-attach to active room automatically on socket reconnect
      if (this.activeRoomId) {
        this.joinRoom({
          roomId: this.activeRoomId,
          playerName: this.playerName,
        }).catch(() => {});
      }
    });

    this.socket.on('disconnect', () => {
      this.onConnectionChange(false, 'reconnecting');
    });

    this.socket.io.on('reconnect_attempt', () => {
      this.onConnectionChange(false, 'reconnecting');
    });

    this.socket.on('room:state', (roomState) => {
      this.onRoomState(roomState);
    });

    this.socket.on('room:color_assigned', ({ color }) => {
      this.playerColor = color;
      this.onColorAssigned(color);
    });

    return this.socket;
  }

  _getStoredToken(roomId) {
    if (!roomId) return null;
    try {
      return window.sessionStorage.getItem(`chess_room_token_${roomId.toUpperCase()}`);
    } catch {
      return null;
    }
  }

  _saveStoredToken(roomId, token) {
    if (!roomId || !token) return;
    try {
      window.sessionStorage.setItem(`chess_room_token_${roomId.toUpperCase()}`, token);
    } catch {
      // ignore storage errors
    }
  }

  _emitWithAck(event, payload) {
    const socket = this._ensureSocket();
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Server did not respond in time.'));
      }, 8000);

      socket.emit(event, payload, (response) => {
        clearTimeout(timeout);
        if (!response || !response.ok) {
          reject(new Error(response?.error || 'Request failed.'));
          return;
        }
        resolve(response);
      });
    });
  }

  async createRoom({ playerName, preferredColor, timeControl }) {
    this.playerName = playerName || '';
    const response = await this._emitWithAck('room:create', {
      playerName,
      preferredColor,
      timeControl,
    });

    this.activeRoomId = response.roomId;
    this.playerColor = response.color;
    this._saveStoredToken(response.roomId, response.playerToken);
    return response;
  }

  async joinRoom({ roomId, playerName }) {
    const normalizedId = String(roomId || '').trim().toUpperCase();
    this.playerName = playerName || '';
    const existingToken = this._getStoredToken(normalizedId);

    const response = await this._emitWithAck('room:join', {
      roomId: normalizedId,
      playerName,
      playerToken: existingToken,
    });

    this.activeRoomId = response.roomId;
    this.playerColor = response.color;
    this._saveStoredToken(response.roomId, response.playerToken);
    return response;
  }

  async sendMove({ from, to, promotion }) {
    if (!this.activeRoomId) throw new Error('Not in an active room.');
    return this._emitWithAck('game:move', {
      roomId: this.activeRoomId,
      playerToken: this._getStoredToken(this.activeRoomId),
      from,
      to,
      promotion,
    });
  }

  async resign() {
    if (!this.activeRoomId) return;
    return this._emitWithAck('game:resign', {
      roomId: this.activeRoomId,
      playerToken: this._getStoredToken(this.activeRoomId),
    });
  }

  async offerDraw() {
    if (!this.activeRoomId) return;
    return this._emitWithAck('game:draw:offer', {
      roomId: this.activeRoomId,
      playerToken: this._getStoredToken(this.activeRoomId),
    });
  }

  async respondDraw(accept) {
    if (!this.activeRoomId) return;
    return this._emitWithAck('game:draw:respond', {
      roomId: this.activeRoomId,
      playerToken: this._getStoredToken(this.activeRoomId),
      accept,
    });
  }

  async requestRematch() {
    if (!this.activeRoomId) return;
    return this._emitWithAck('game:rematch', {
      roomId: this.activeRoomId,
      playerToken: this._getStoredToken(this.activeRoomId),
    });
  }

  leaveRoom() {
    if (this.socket && this.activeRoomId) {
      this.socket.emit('room:leave');
    }
    this.activeRoomId = null;
    this.playerColor = null;
  }
}
